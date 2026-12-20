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
    expect(mcpText).toContain("verify_remote_commit");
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
            tests: [{ command: "pnpm test", exit_code: 0, ran_at: "2026-12-19T12:00:00.000Z" }],
            git: { branch: "hivemd/task-001", commit_sha: "a".repeat(40), dirty: false, observed_at: "2026-12-19T12:01:00.000Z", published_branch: "handoff/task-001" },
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
      checkpoints: [{ summary: "Cloud checkpoint", agentId: "ci-agent", tests: [{ ran_at: "2026-12-19T12:00:00.000Z" }], git: { observed_at: "2026-12-19T12:01:00.000Z" } }],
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
      const saved = await worker.fetch(new Request(`https://hivemd.example/api/tasks/TASK-001/checkpoints/${checkpointId}/remote`, { method: "POST", headers: { Authorization: `Bearer ${adminToken}` } }), { ...env, HIVEMD_GITHUB_REPOSITORY: "example/project" });
      const savedResult = await saved.json();
      expect(savedResult).toMatchObject({ status: "verified", checkedAt: expect.any(String), checkedBy: expect.any(String) });
      const reread = await worker.fetch(new Request("https://hivemd.example/api/tasks/TASK-001", { headers: { Authorization: `Bearer ${adminToken}` } }), env);
      expect(await reread.json()).toMatchObject({ checkpoints: [{ id: checkpointId, remoteVerification: savedResult }] });
      const mcpVerify = await worker.fetch(new Request("https://hivemd.example/api/mcp", { method: "POST", headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 80, method: "tools/call", params: { name: "verify_remote_commit", arguments: { task_id: "TASK-001", checkpoint_id: checkpointId } } }) }), { ...env, HIVEMD_GITHUB_REPOSITORY: "example/project" });
      expect(await mcpVerify.text()).toContain("checkedAt");
      expect((await verify("TASK-999")).status).toBe(404);
      expect(remote).toHaveBeenCalledTimes(3);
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

describe("background push delivery", () => {
  it("queues an event without an open dashboard, retries a failed push and does not resend a successful one", async () => {
    const db = createSqliteBackedD1Mock();
    const adminToken = "hmd_admin_worker_secret_token_32chars_minimum";
    const keyPair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    const publicKey = Buffer.from(await crypto.subtle.exportKey("raw", keyPair.publicKey)).toString("base64url");
    const privateKey = (await crypto.subtle.exportKey("jwk", keyPair.privateKey)).d!;
    const clientKeys = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
    const p256dh = Buffer.from(await crypto.subtle.exportKey("raw", clientKeys.publicKey)).toString("base64url");
    const auth = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url");
    const env: Env = { DB: db, HIVEMARK_ADMIN_TOKEN: adminToken, HIVEMD_VAPID_PUBLIC_KEY: publicKey, HIVEMD_VAPID_PRIVATE_KEY: privateKey, HIVEMD_VAPID_SUBJECT: "mailto:admin@example.com" };
    const initial = Date.now();
    const now = vi.spyOn(Date, "now").mockReturnValue(initial);
    const send = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(null, { status: 503 })).mockResolvedValue(new Response(null, { status: 201 }));
    try {
      const sub = await worker.fetch(new Request("https://hivemd.example/api/push/subscription", { method: "POST", headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: "https://fcm.googleapis.com/fcm/send/example", keys: { p256dh, auth }, preferences: { lease: false, ci: true, review: false } }) }), env);
      expect(sub.status).toBe(200);
      const checkSubscription = () => worker.fetch(new Request("https://hivemd.example/api/push/check", { method: "POST", headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: "https://fcm.googleapis.com/fcm/send/example" }) }), env);
      expect(await (await checkSubscription()).json()).toEqual({ registered: true });
      const workspace = await db.prepare("SELECT id FROM workspaces LIMIT 1").first<{ id: string }>();
      await db.prepare("INSERT INTO agent_logs (id, workspace_id, task_id, agent_id, action, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .bind("event-1", workspace!.id, "TASK-001", "github", "task.github_webhook", JSON.stringify({ event: "check_run", action: "completed", details: { conclusion: "failure" } }), initial + 1).run();
      now.mockReturnValue(initial + 2);
      await worker.scheduled({}, env);
      expect(send).toHaveBeenCalledTimes(1);
      const failed = await db.prepare("SELECT attempts, delivered_at FROM push_jobs").first<{ attempts: number; delivered_at: number | null }>();
      expect(failed).toMatchObject({ attempts: 1, delivered_at: null });
      const retryStatus = await worker.fetch(new Request("https://hivemd.example/api/push/status", { headers: { Authorization: `Bearer ${adminToken}` } }), env);
      expect(await retryStatus.json()).toMatchObject({ pending: 1, retrying: 1 });
      const forbiddenStatus = await worker.fetch(new Request("https://hivemd.example/api/push/status"), env);
      expect(forbiddenStatus.status).toBe(401);
      await worker.scheduled({}, env);
      expect(send).toHaveBeenCalledTimes(1);
      now.mockReturnValue(initial + 60003);
      await worker.scheduled({}, env);
      expect(send).toHaveBeenCalledTimes(2);
      const success = await db.prepare("SELECT attempts, delivered_at FROM push_jobs").first<{ attempts: number; delivered_at: number | null }>();
      expect(success?.attempts).toBe(1);
      expect(success?.delivered_at).not.toBeNull();
      await worker.scheduled({}, env);
      expect(send).toHaveBeenCalledTimes(2);

      const { saveSubscription } = await import("../src/push-delivery.js");
      await saveSubscription(db, workspace!.id, "token:revoked-id", { endpoint: "https://fcm.googleapis.com/fcm/send/revoked", keys: { p256dh, auth }, preferences: { lease: true, ci: true, review: true } }, publicKey);
      await saveSubscription(db, workspace!.id, "token:old-key", { endpoint: "https://fcm.googleapis.com/fcm/send/old-key", keys: { p256dh, auth }, preferences: { lease: true, ci: true, review: true } }, "old-key");
      await worker.scheduled({}, env);
      const active = await db.prepare("SELECT COUNT(*) AS count FROM push_subscriptions").first<{ count: number }>();
      expect(active?.count).toBe(1);

      now.mockReturnValue(initial + 60004);
      const update = await worker.fetch(new Request("https://hivemd.example/api/push/subscription", { method: "POST", headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: "https://fcm.googleapis.com/fcm/send/example", keys: { p256dh, auth }, preferences: { lease: true, ci: true, review: false } }) }), env);
      expect(update.status).toBe(200);
      const create = await worker.fetch(new Request("https://hivemd.example/api/tasks", { method: "POST", headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" }, body: JSON.stringify({ title: "Lease test", objective: "Check expiry", complexity: "low" }) }), env);
      expect(create.status).toBe(201);
      const claimTime = initial + 60005;
      await db.prepare("UPDATE tasks SET status='claimed', assignee='agent', claimed_at=?, lease_expires_at=? WHERE workspace_id=? AND id='TASK-001'").bind(claimTime, claimTime + 1000, workspace!.id).run();
      now.mockReturnValue(claimTime + 2000);
      await worker.scheduled({}, env);
      expect(send).toHaveBeenCalledTimes(3);
      const service = new (await import("../src/cloud-vault.js")).CloudHivemarkService(db);
      await service.initialize();
      await service.repo.reapExpiredLocks(workspace!.id, new Date(Date.now()));
      await worker.scheduled({}, env);
      expect(send).toHaveBeenCalledTimes(3);

      now.mockReturnValue(claimTime + 3000);
      await db.prepare("INSERT INTO agent_logs (id, workspace_id, task_id, agent_id, action, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .bind("event-2", workspace!.id, "TASK-001", "github", "task.github_webhook", JSON.stringify({ event: "check_run", action: "completed", details: { conclusion: "failure" } }), Date.now()).run();
      send.mockResolvedValueOnce(new Response(null, { status: 410 }));
      await worker.scheduled({}, env);
      expect(send).toHaveBeenCalledTimes(4);
      const remaining = await db.prepare("SELECT COUNT(*) AS count FROM push_subscriptions").first<{ count: number }>();
      expect(remaining?.count).toBe(0);
      expect(await (await checkSubscription()).json()).toEqual({ registered: false });
    } finally { now.mockRestore(); send.mockRestore(); }
  });
});

describe("webhook to background push", () => {
  it("persists a signed delivery and sends it during a scheduled run without a dashboard request", async () => {
    const db = createSqliteBackedD1Mock();
    const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    const client = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
    const secret = "test-webhook-secret";
    const admin = "hmd_admin_worker_secret_token_32chars_minimum";
    const env: Env = { DB: db, HIVEMARK_ADMIN_TOKEN: admin, HIVEMD_GITHUB_REPOSITORY: "example/project", HIVEMD_GITHUB_WEBHOOK_SECRET: secret,
      HIVEMD_VAPID_PUBLIC_KEY: Buffer.from(await crypto.subtle.exportKey("raw", pair.publicKey)).toString("base64url"),
      HIVEMD_VAPID_PRIVATE_KEY: (await crypto.subtle.exportKey("jwk", pair.privateKey)).d!, HIVEMD_VAPID_SUBJECT: "mailto:admin@example.com" };
    const base = Date.now();
    const now = vi.spyOn(Date, "now").mockReturnValue(base);
    const push = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 201 }));
    try {
      const subscription = { endpoint: "https://fcm.googleapis.com/fcm/send/example", keys: { p256dh: Buffer.from(await crypto.subtle.exportKey("raw", client.publicKey)).toString("base64url"), auth: Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url") }, preferences: { lease: false, ci: true, review: false } };
      const registered = await worker.fetch(new Request("https://hivemd.example/api/push/subscription", { method: "POST", headers: { Authorization: `Bearer ${admin}`, "Content-Type": "application/json" }, body: JSON.stringify(subscription) }), env);
      expect(registered.status).toBe(200);
      const workspace = await db.prepare("SELECT id FROM workspaces LIMIT 1").first<{ id: string }>();
      await db.prepare("INSERT INTO agent_logs (id, workspace_id, task_id, agent_id, action, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .bind("linked-pr", workspace!.id, "TASK-001", "agent", "task.pull_request_linked", JSON.stringify({ url: "https://github.com/example/project/pull/42" }), base).run();
      now.mockReturnValue(base + 1000);
      const body = JSON.stringify({ action: "completed", repository: { full_name: "example/project" }, check_run: { status: "completed", conclusion: "failure", head_sha: "a".repeat(40), pull_requests: [{ number: 42 }] } });
      const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
      const signature = Buffer.from(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body))).toString("hex");
      const webhook = await worker.fetch(new Request("https://hivemd.example/api/webhooks/github", { method: "POST", headers: { "x-hub-signature-256": `sha256=${signature}`, "x-github-delivery": "1234-abcd", "x-github-event": "check_run" }, body }), env);
      expect(webhook.status).toBe(200);
      const inbox = await worker.fetch(new Request("https://hivemd.example/api/notifications", { headers: { Authorization: `Bearer ${admin}` } }), env);
      expect(await inbox.json()).toMatchObject({ notifications: [{ taskId: "TASK-001", reason: "ci" }] });
      // GitHub redeliveries must not create duplicate inbox events or pushes.
      const repeated = await worker.fetch(new Request("https://hivemd.example/api/webhooks/github", { method: "POST", headers: { "x-hub-signature-256": `sha256=${signature}`, "x-github-delivery": "1234-abcd", "x-github-event": "check_run" }, body }), env);
      expect(repeated.status).toBe(200);
      const inboxAfterRetry = await worker.fetch(new Request("https://hivemd.example/api/notifications", { headers: { Authorization: `Bearer ${admin}` } }), env);
      expect((await inboxAfterRetry.json() as { notifications: unknown[] }).notifications).toHaveLength(1);
      expect(push).not.toHaveBeenCalled();
      now.mockReturnValue(base + 2000);
      await worker.scheduled({}, env);
      expect(push).toHaveBeenCalledOnce();
      expect(push.mock.calls[0]![0]).toBe(subscription.endpoint);
      const sent = await db.prepare("SELECT delivered_at FROM push_jobs").first<{ delivered_at: number | null }>();
      expect(sent?.delivered_at).not.toBeNull();
    } finally { now.mockRestore(); push.mockRestore(); }
  });
});

describe("GitHub webhook delivery recovery", () => {
  it("retries failed GitHub deliveries with backoff and stops when received", async () => {
    const db = createSqliteBackedD1Mock();
    const env: Env = { DB: db, HIVEMARK_ADMIN_TOKEN: "hmd_admin_worker_secret_token_32chars_minimum", HIVEMD_GITHUB_REPOSITORY: "example/project", HIVEMD_GITHUB_WEBHOOK_SECRET: "test-webhook-secret", HIVEMD_GITHUB_WEBHOOK_ID: "42", HIVEMD_GITHUB_WEBHOOK_TOKEN: "test-webhook-token" };
    const base = Date.now();
    const now = vi.spyOn(Date, "now").mockReturnValue(base);
    let postCount = 0;
    const gh = vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      expect(String(url)).toMatch(/^https:\/\/api\.github\.com\/repos\/example\/project\/hooks\/42\/deliveries/);
      if (init?.method === "POST") return new Response(null, { status: ++postCount === 1 ? 503 : 202 });
      return Response.json([{ id: 123, guid: "1234-abcd", status: "Invalid HTTP Response: 503", event: "check_run", delivered_at: new Date(base).toISOString() }], { headers: { Link: '<https://evil.example/steal>; rel="next"' } });
    });
    try {
      await worker.scheduled({}, env);
      expect(gh.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
      await worker.scheduled({}, env);
      expect(gh.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
      now.mockReturnValue(base + 60001);
      await worker.scheduled({}, env);
      expect(gh.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(2);
      const workspace = await db.prepare("SELECT id FROM workspaces LIMIT 1").first<{ id: string }>();
      await db.prepare("INSERT INTO github_webhook_events (workspace_id, delivery_id, event, action, repository, pull_numbers, details, received_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(workspace!.id, "1234-abcd", "check_run", "completed", "example/project", "[]", "{}", Date.now()).run();
      now.mockReturnValue(base + 180002);
      await worker.scheduled({}, env);
      expect(gh.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(2);
      const remaining = await db.prepare("SELECT COUNT(*) AS count FROM github_webhook_retries").first<{ count: number }>();
      expect(remaining?.count).toBe(0);
    } finally { now.mockRestore(); gh.mockRestore(); }
  });
});

it("honors GitHub webhook delivery API rate limits between scheduled runs", async () => {
  const db = createSqliteBackedD1Mock();
  const env: Env = { DB: db, HIVEMARK_ADMIN_TOKEN: "hmd_admin_worker_secret_token_32chars_minimum", HIVEMD_GITHUB_REPOSITORY: "example/project", HIVEMD_GITHUB_WEBHOOK_SECRET: "test-webhook-secret", HIVEMD_GITHUB_WEBHOOK_ID: "42", HIVEMD_GITHUB_WEBHOOK_TOKEN: "token" };
  const base = Date.now();
  const now = vi.spyOn(Date, "now").mockReturnValue(base);
  const github = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 429, headers: { "Retry-After": "120" } }));
  try {
    await worker.scheduled({}, env);
    await worker.scheduled({}, env);
    expect(github).toHaveBeenCalledTimes(1);
    const status = await worker.fetch(new Request("https://hivemd.example/api/push/status", { headers: { Authorization: `Bearer ${env.HIVEMARK_ADMIN_TOKEN}` } }), env);
    expect(await status.json()).toMatchObject({ webhookRecoveryConfigured: true, webhookLastStatus: 429 });
    now.mockReturnValue(base + 120001);
    await worker.scheduled({}, env);
    expect(github).toHaveBeenCalledTimes(2);
  } finally { now.mockRestore(); github.mockRestore(); }
});

describe("integration health", () => {
  it("reports setup and observed delivery without exposing secrets", async () => {
    const db = createSqliteBackedD1Mock();
    const admin = "hmd_admin_worker_secret_token_32chars_minimum";
    const env: Env = { DB: db, HIVEMARK_ADMIN_TOKEN: admin, HIVEMARK_AGENT_API_TOKEN: "hmd_agent_worker_secret_token_32chars_minimum" };
    const check = () => worker.fetch(new Request("https://hivemd.example/api/integrations/health", { headers: { Authorization: `Bearer ${admin}` } }), env);
    expect((await worker.fetch(new Request("https://hivemd.example/api/integrations/health"), env)).status).toBe(401);
    expect((await worker.fetch(new Request("https://hivemd.example/api/integrations/health", { headers: { Authorization: `Bearer ${env.HIVEMARK_AGENT_API_TOKEN}` } }), env)).status).toBe(403);
    const initial = await check();
    expect(initial.status).toBe(200);
    expect(await initial.json()).toMatchObject({ repository: { configured: false, access: "not_checked" }, webhook: { configured: false, lastReceivedAt: null }, recovery: { configured: false }, push: { configured: false } });
    Object.assign(env, { HIVEMD_GITHUB_REPOSITORY: "example/project", HIVEMD_GITHUB_TOKEN: "private-token", HIVEMD_GITHUB_WEBHOOK_SECRET: "webhook-secret", HIVEMD_GITHUB_WEBHOOK_ID: "42", HIVEMD_GITHUB_WEBHOOK_TOKEN: "recovery-secret", HIVEMD_VAPID_PUBLIC_KEY: "public", HIVEMD_VAPID_PRIVATE_KEY: "private", HIVEMD_VAPID_SUBJECT: "mailto:admin@example.com" });
    const github = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 200 }));
    try {
      const workspace = await db.prepare("SELECT id FROM workspaces LIMIT 1").first<{ id: string }>();
      await db.prepare("INSERT INTO github_webhook_events (workspace_id, delivery_id, event, repository, pull_numbers, details, received_at) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(workspace!.id, "event", "check_run", "example/project", "[]", "{}", 1735689600000).run();
      const response = await check();
      const text = await response.text();
      expect(JSON.parse(text)).toMatchObject({ repository: { configured: true, access: "ok" }, webhook: { configured: true, lastReceivedAt: "2025-01-01T00:00:00.000Z" }, recovery: { configured: true }, push: { configured: true } });
      expect(text).not.toContain("private-token");
      expect(text).not.toContain("webhook-secret");
      expect(text).not.toContain("recovery-secret");
      github.mockResolvedValueOnce(new Response(null, { status: 403 }));
      expect(await (await check()).json()).toMatchObject({ repository: { access: "error" } });
    } finally { github.mockRestore(); }
  });
});

describe("background test push", () => {
  it("queues only the owner's device, retries, and reports push-service acceptance", async () => {
    const db = createSqliteBackedD1Mock();
    const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    const client = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
    const admin = "hmd_admin_worker_secret_token_32chars_minimum";
    const agent = "hmd_agent_worker_secret_token_32chars_minimum";
    const env: Env = { DB: db, HIVEMARK_ADMIN_TOKEN: admin, HIVEMARK_AGENT_API_TOKEN: agent, HIVEMD_VAPID_PUBLIC_KEY: Buffer.from(await crypto.subtle.exportKey("raw", pair.publicKey)).toString("base64url"), HIVEMD_VAPID_PRIVATE_KEY: (await crypto.subtle.exportKey("jwk", pair.privateKey)).d!, HIVEMD_VAPID_SUBJECT: "mailto:admin@example.com" };
    const endpoint = "https://fcm.googleapis.com/fcm/send/test";
    const headers = { Authorization: `Bearer ${admin}`, "Content-Type": "application/json" };
    const request = (method: string, path: string, body?: unknown, token = admin) => worker.fetch(new Request(`https://hivemd.example${path}`, { method, headers: { ...headers, Authorization: `Bearer ${token}` }, ...(body ? { body: JSON.stringify(body) } : {}) }), env);
    const base = Date.now();
    const now = vi.spyOn(Date, "now").mockReturnValue(base);
    const push = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(null, { status: 503 })).mockResolvedValue(new Response(null, { status: 201 }));
    try {
      expect((await request("POST", "/api/push/test", { endpoint })).status).toBe(404);
      const subscription = { endpoint, keys: { p256dh: Buffer.from(await crypto.subtle.exportKey("raw", client.publicKey)).toString("base64url"), auth: Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url") }, preferences: { lease: false, ci: true, review: false } };
      expect((await request("POST", "/api/push/subscription", subscription)).status).toBe(200);
      const queued = await request("POST", "/api/push/test", { endpoint });
      expect(queued.status).toBe(202);
      const { id } = await queued.json() as { id: string };
      const statusPath = `/api/push/test?id=${encodeURIComponent(id)}`;
      expect(await (await request("GET", statusPath)).json()).toMatchObject({ status: "queued", attempts: 0 });
      expect((await request("GET", statusPath, undefined, agent)).status).toBe(404);
      expect((await request("POST", "/api/push/test", { endpoint }, agent)).status).toBe(404);
      expect((await request("POST", "/api/push/test", { endpoint })).status).toBe(429);
      await worker.scheduled({}, env);
      expect(await (await request("GET", statusPath)).json()).toMatchObject({ status: "retrying", attempts: 1, error: "Push service HTTP 503" });
      now.mockReturnValue(base + 60001);
      await worker.scheduled({}, env);
      expect(await (await request("GET", statusPath)).json()).toMatchObject({ status: "accepted", attempts: 1, error: null });
      expect(push).toHaveBeenCalledTimes(2);
      expect((await request("POST", "/api/push/test", { endpoint })).status).toBe(429);
    } finally { now.mockRestore(); push.mockRestore(); }
  });
});
