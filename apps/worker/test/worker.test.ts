import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import type { D1DatabaseLike, D1PreparedStatementLike } from "@hivemark/db";
import worker, { type Env } from "../src/index.js";

function createSqliteBackedD1Mock(): D1DatabaseLike {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON;");

  const wrap = (sql: string, params: unknown[] = []): D1PreparedStatementLike => ({
    bind: (...values: unknown[]) => wrap(sql, values),
    all: async <T = Record<string, unknown>>() => {
      const normalized = sql.trim();
      const stmt = db.prepare(normalized);
      if (
        /^SELECT\b/i.test(normalized) ||
        /\bRETURNING\b/i.test(normalized)
      ) {
        return { results: stmt.all(...(params as [])) as T[], meta: { changes: 0 } };
      }
      const res = stmt.run(...(params as []));
      return { results: [] as T[], meta: { changes: Number(res.changes) } };
    },
    first: async <T = Record<string, unknown>>() => {
      const row = db.prepare(sql).get(...(params as [])) as T | undefined;
      return row ?? null;
    },
    run: async () => {
      const res = db.prepare(sql).run(...(params as []));
      return { success: true, meta: { changes: Number(res.changes) } };
    },
  });

  return {
    prepare: (query: string) => wrap(query),
    batch: async <T = unknown>(statements: D1PreparedStatementLike[]) => {
      const results: Array<{ results?: T[]; meta?: { changes?: number } }> = [];
      for (const s of statements) {
        results.push(await s.all<T>());
      }
      return results;
    },
  };
}

describe("Cloudflare Worker D1 + Remote MCP", () => {
  it("serves auth sessions, D1 tasks, RBAC vault routes, and Streamable HTTP /api/mcp", async () => {
    const adminToken = "hmd_admin_worker_secret_token_32chars_minimum";
    const env: Env = {
      DB: createSqliteBackedD1Mock(),
      HIVEMARK_ADMIN_TOKEN: adminToken,
      HIVEMARK_WORKSPACE_SLUG: "cf-team",
      HIVEMARK_WORKSPACE_NAME: "Cloudflare Team",
    };

    // 1. Public health check
    const health = await worker.fetch(
      new Request("https://hivemd.example/api/health"),
      env
    );
    expect(health.status).toBe(200);
    const healthJson = (await health.json()) as { dialect: string; workspace?: unknown };
    expect(healthJson.dialect).toBe("d1");
    expect(healthJson.workspace).toBeUndefined();

    // 2. Unauthenticated /api/tasks -> 401
    expect(
      (
        await worker.fetch(new Request("https://hivemd.example/api/tasks"), env)
      ).status
    ).toBe(401);

    // 3. Fresh workspace starts clean with 0 default tasks
    const initialTasksRes = await worker.fetch(
      new Request("https://hivemd.example/api/tasks", {
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
      env
    );
    expect(initialTasksRes.status).toBe(200);
    const initialTasksJson = (await initialTasksRes.json()) as {
      tasks: Array<{ id: string }>;
    };
    expect(initialTasksJson.tasks).toHaveLength(0);

    // 4. Creating a real task works cleanly
    const createRes = await worker.fetch(
      new Request("https://hivemd.example/api/tasks", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${adminToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: "First real task",
          objective: "Verify clean workspace creation",
          complexity: "low",
        }),
      }),
      env
    );
    expect(createRes.status).toBe(201);
    const createdJson = (await createRes.json()) as { task: { id: string } };
    expect(createdJson.task.id).toBe("TASK-001");

    // 5. Remote MCP tools/list via WebStandardStreamableHTTPServerTransport
    const mcpRes = await worker.fetch(
      new Request("https://hivemd.example/api/mcp", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${adminToken}`,
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/list",
        }),
      }),
      env
    );
    expect(mcpRes.status).toBe(200);
    const mcpText = await mcpRes.text();
    expect(mcpText).toContain("claim_next_task");
    expect(mcpText).toContain("write_vault_note");
    expect(mcpText).toContain("report_progress");
    expect(mcpText).toContain("resume_task");

    // 6. Invalid role on POST /api/auth/tokens is rejected (400)
    const badRoleRes = await worker.fetch(
      new Request("https://hivemd.example/api/auth/tokens", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${adminToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ name: "bad", role: "superadmin" }),
      }),
      env
    );
    expect(badRoleRes.status).toBe(400);

    // 7. Create an agent token and verify leading-whitespace tasks/ write-guard cannot be bypassed
    const agentTokRes = await worker.fetch(
      new Request("https://hivemd.example/api/auth/tokens", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${adminToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ name: "ci-agent", role: "agent" }),
      }),
      env
    );
    expect(agentTokRes.status).toBe(200);
    const { rawToken: agentToken } = (await agentTokRes.json()) as {
      rawToken: string;
    };

    const bypassRes = await worker.fetch(
      new Request("https://hivemd.example/api/vault/file", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${agentToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          relPath: " tasks/TASK-001.md",
          content: "# hijacked",
        }),
      }),
      env
    );
    expect(bypassRes.status).toBe(403);

    // 8. CORS headers on /api/health and OPTIONS preflight + /api/tasks & /api/logs filters
    const corsEnv = {
      ...env,
      HIVEMARK_CORS_ORIGINS: "https://app.hivemd.example",
    };
    const preflightRes = await worker.fetch(
      new Request("https://hivemd.example/api/health", {
        method: "OPTIONS",
        headers: { Origin: "https://app.hivemd.example" },
      }),
      corsEnv
    );
    expect(preflightRes.status).toBe(204);
    expect(preflightRes.headers.get("Access-Control-Allow-Origin")).toBe(
      "https://app.hivemd.example"
    );

    const healthRes = await worker.fetch(
      new Request("https://hivemd.example/api/health", {
        method: "GET",
        headers: { Origin: "https://app.hivemd.example" },
      }),
      corsEnv
    );
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get("Access-Control-Allow-Origin")).toBe(
      "https://app.hivemd.example"
    );

    const claimRes = await worker.fetch(
      new Request("https://hivemd.example/api/tasks/claim", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${adminToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ agentId: "ci-agent", currentModel: "auto" }),
      }),
      env
    );
    expect(claimRes.status).toBe(200);
    const claimed = await claimRes.json() as { task: { id: string; claimedAt: string } };
    const progressRes = await worker.fetch(new Request("https://hivemd.example/api/mcp", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${adminToken}`,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "report_progress",
          arguments: {
            task_id: claimed.task.id,
            claimed_at: claimed.task.claimedAt,
            agent_id: "ci-agent",
            stage: "testing",
            summary: "Cloud checkpoint",
            next_step: "Finish smoke test",
            context: { references: ["knowledge/smoke-test.md"] },
            git: { branch: "hivemd/task-001", commit_sha: "a".repeat(40), dirty: false, published_branch: "handoff/task-001" },
          },
        },
      }),
    }), env);
    expect(progressRes.status).toBe(200);
    const progressBody = await progressRes.text();
    expect(progressBody).toContain("Cloud checkpoint");
    expect(progressBody).not.toContain('"isError":true');
    const attentionList = await worker.fetch(new Request("https://hivemd.example/api/tasks?attention=1", {
      headers: { Authorization: `Bearer ${adminToken}` },
    }), env);
    expect(await attentionList.json()).toMatchObject({
      tasks: [{ id: claimed.task.id, recovery: { checkpointId: expect.any(String), leaseExpired: false } }],
    });
    const pullUrl = "https://github.com/example/project/pull/42";
    const linkRes = await worker.fetch(new Request("https://hivemd.example/api/mcp", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${adminToken}`,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "link_task_pull_request",
          arguments: { task_id: claimed.task.id, claimed_at: claimed.task.claimedAt, agent_id: "ci-agent", url: pullUrl, move_to_review: false },
        },
      }),
    }), env);
    expect(await linkRes.text()).toContain(pullUrl);
    const detailsRes = await worker.fetch(new Request("https://hivemd.example/api/tasks/TASK-001", {
      headers: { Authorization: `Bearer ${adminToken}` },
    }), env);
    const taskDetails = await detailsRes.json() as { checkpoints: Array<{ id: string }> };
    expect(taskDetails).toMatchObject({
      checkpoints: [{ summary: "Cloud checkpoint", agentId: "ci-agent" }],
      git: { source: "reported", branch: "hivemd/task-001" },
      pullRequests: [{ url: pullUrl, agentId: "ci-agent" }],
      events: expect.arrayContaining([expect.objectContaining({ action: "task.pull_request_linked" })]),
    });

    const checkpointId = taskDetails.checkpoints[0]!.id;
    const remote = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      expect(String(url)).toBe("https://api.github.com/repos/example/project/branches/handoff%2Ftask-001");
      return Response.json({ commit: { sha: "a".repeat(40) } });
    });
    try {
      const verify = (taskId: string) => worker.fetch(new Request(
        `https://hivemd.example/api/tasks/${taskId}/checkpoints/${checkpointId}/remote`,
        { headers: { Authorization: `Bearer ${adminToken}` } }
      ), { ...env, HIVEMD_GITHUB_REPOSITORY: "example/project" });
      const verified = await verify("TASK-001");
      expect(await verified.json()).toMatchObject({ status: "verified", repository: "example/project" });
      expect((await verify("TASK-999")).status).toBe(404);
      expect(remote).toHaveBeenCalledTimes(1);
    } finally {
      remote.mockRestore();
    }

    const filteredTasksRes = await worker.fetch(
      new Request("https://hivemd.example/api/tasks?status=claimed", {
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
      env
    );
    expect(filteredTasksRes.status).toBe(200);
    const filteredTasksJson = (await filteredTasksRes.json()) as {
      tasks: Array<{ id: string }>;
      countsByStatus: Record<string, number>;
    };
    expect(filteredTasksJson.tasks).toHaveLength(1);
    expect(filteredTasksJson.countsByStatus.claimed).toBe(1);

    const filteredLogsRes = await worker.fetch(
      new Request("https://hivemd.example/api/logs?taskId=TASK-001", {
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
      env
    );
    expect(filteredLogsRes.status).toBe(200);
    const filteredLogsJson = (await filteredLogsRes.json()) as {
      logs: Array<{ taskId: string | null }>;
    };
    expect(filteredLogsJson.logs.length).toBeGreaterThan(0);
    expect(filteredLogsJson.logs.every((l) => l.taskId === "TASK-001")).toBe(true);

    const handoff = await worker.fetch(new Request("https://hivemd.example/api/tasks/TASK-001/handoff", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ agentId: "ci-agent", notes: "Continue with the saved checkpoint" }),
    }), env);
    expect(handoff.status).toBe(200);

    const resume = await worker.fetch(new Request("https://hivemd.example/api/mcp", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${adminToken}`,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "resume_task", arguments: { task_id: "TASK-001", agent_id: "next-agent" } },
      }),
    }), env);
    expect(resume.status).toBe(200);
    const resumedBody = await resume.text();
    expect(resumedBody).toContain("Finish smoke test");
    expect(resumedBody).toContain("knowledge/smoke-test.md");
    expect(resumedBody).toContain("handoff/task-001");
    const resumedDetails = await worker.fetch(new Request("https://hivemd.example/api/tasks/TASK-001", {
      headers: { Authorization: `Bearer ${adminToken}` },
    }), env);
    const resumedTask = await resumedDetails.json() as { task: { id: string; claimedAt: string } };
    expect(resumedTask).toMatchObject({
      task: { status: "claimed", assignee: "next-agent" },
      checkpoints: [{ summary: "Cloud checkpoint", agentId: "ci-agent" }],
    });

    const sha = "d".repeat(40);
    let merged = false;
    const github = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      if (String(url).includes("/check-runs?")) return Response.json({
        total_count: 1, check_runs: [{ name: "Build", status: "completed", conclusion: "success" }],
      });
      if (String(url).includes("/status?")) return Response.json({ total_count: 0, statuses: [] });
      expect(String(url)).toBe("https://api.github.com/repos/example/project/pulls/42");
      return Response.json({
        title: "Workspace change",
        state: merged ? "closed" : "open",
        merged,
        merged_at: merged ? "2026-12-19T12:00:00Z" : null,
        merge_commit_sha: merged ? sha : null,
        changed_files: 1,
        base: { ref: "main" },
        head: { sha },
      });
    });
    try {
      const submit = await worker.fetch(new Request("https://hivemd.example/api/mcp", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${adminToken}`,
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
          jsonrpc: "2.0", id: 4, method: "tools/call",
          params: {
            name: "link_task_pull_request",
            arguments: { task_id: resumedTask.task.id, claimed_at: resumedTask.task.claimedAt, agent_id: "next-agent", url: pullUrl },
          },
        }),
      }), env);
      const payload = (await submit.text()).split("\n").find((line) => line.startsWith("data: "));
      const message = JSON.parse(payload!.slice("data: ".length)) as { result: { content: [{ text: string }] } };
      expect(JSON.parse(message.result.content[0].text)).toMatchObject({
        movedToReview: true, task: { status: "review", assignee: null },
      });
      merged = true;
      const reviewStatus = await worker.fetch(new Request("https://hivemd.example/api/tasks/review-status?tasks=TASK-001", {
        headers: { Authorization: `Bearer ${adminToken}` },
      }), env);
      const board = await reviewStatus.json() as { reviews: Record<string, { checkedAt: string }> };
      expect(board).toMatchObject({ reviews: { "TASK-001": { status: "merged", ci: "passed", url: pullUrl } } });
      const afterMerge = await worker.fetch(new Request("https://hivemd.example/api/tasks/TASK-001", {
        headers: { Authorization: `Bearer ${adminToken}` },
      }), env);
      const inspector = await afterMerge.json() as { pullRequests: Array<{ id: string }> };
      expect(inspector).toMatchObject({
        task: { status: "review", assignee: null, evidence: null },
        pullRequests: [{ url: pullUrl, snapshot: { status: "merged", ci: "passed", checkedAt: board.reviews["TASK-001"]!.checkedAt } }],
      });
      github.mockClear();
      const snapshot = await worker.fetch(new Request(
        `https://hivemd.example/api/tasks/TASK-001/pull-requests/${inspector.pullRequests[0]!.id}/status`,
        { headers: { Authorization: `Bearer ${adminToken}` } }
      ), env);
      expect(await snapshot.json()).toMatchObject({ status: "merged", ci: "passed", checkedAt: expect.any(String) });
      expect(github).not.toHaveBeenCalled();
    } finally {
      github.mockRestore();
    }
  });
});

describe("GitHub webhooks", () => {
  it("authenticates deliveries, stores their status, and deduplicates retries", async () => {
    const db = createSqliteBackedD1Mock();
    const secret = "test-webhook-secret";
    const env: Env = { DB: db, HIVEMARK_ADMIN_TOKEN: "hmd_admin_worker_secret_token_32chars_minimum", HIVEMD_GITHUB_REPOSITORY: "example/project", HIVEMD_GITHUB_WEBHOOK_SECRET: secret };
    const body = JSON.stringify({ action: "completed", repository: { full_name: "example/project" }, check_run: { status: "completed", conclusion: "failure", head_sha: "a".repeat(40), pull_requests: [{ number: 42 }] } });
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const signature = [...new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    const send = (sig: string) => worker.fetch(new Request("https://hivemd.example/api/webhooks/github", { method: "POST", headers: { "x-hub-signature-256": `sha256=${sig}`, "x-github-delivery": "1234-abcd", "x-github-event": "check_run" }, body }), env);
    expect((await send("0".repeat(64))).status).toBe(401);
    const workspace = await db.prepare("SELECT id FROM workspaces LIMIT 1").first<{ id: string }>();
    await db.prepare("INSERT INTO agent_logs (id, workspace_id, task_id, agent_id, action, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind("link-1", workspace!.id, "TASK-001", "agent", "task.pull_request_linked", JSON.stringify({ url: "https://github.com/example/project/pull/42" }), Date.now()).run();
    const first = await send(signature);
    expect(await first.json()).toMatchObject({ accepted: true, duplicate: false });
    expect(await (await send(signature)).json()).toMatchObject({ accepted: true, duplicate: true });
    const rows = await db.prepare("SELECT event, pull_numbers, details FROM github_webhook_events").all<{ event: string; pull_numbers: string; details: string }>();
    expect(rows.results).toHaveLength(1);
    expect(JSON.parse(rows.results![0]!.details)).toMatchObject({ status: "completed", conclusion: "failure", headSha: "a".repeat(40) });
    expect(JSON.parse(rows.results![0]!.pull_numbers)).toEqual([42]);
    const taskEvents = await db.prepare("SELECT task_id, payload_json FROM agent_logs WHERE action = 'task.github_webhook'").all<{ task_id: string; payload_json: string }>();
    expect(taskEvents.results).toHaveLength(1);
    expect(taskEvents.results![0]!.task_id).toBe("TASK-001");
    expect(JSON.parse(taskEvents.results![0]!.payload_json).details.conclusion).toBe("failure");
    const inbox = await worker.fetch(new Request("https://hivemd.example/api/notifications", { headers: { Authorization: `Bearer ${env.HIVEMARK_ADMIN_TOKEN}` } }), env);
    expect(inbox.status).toBe(200);
    expect(await inbox.json()).toMatchObject({ notifications: [{ taskId: "TASK-001", reason: "ci" }] });
    expect((await worker.fetch(new Request("https://hivemd.example/api/notifications"), env)).status).toBe(401);
  });
});
