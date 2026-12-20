import { checkHandoffVerification } from "./handoff-verification-helper.js";
import { checkPullRequestHistory } from "./pull-request-history-helper.js";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import {
  D1HivemarkRepository,
  HttpD1RestExecutor,
  WorkerD1BindingExecutor,
  claimNextTaskWithScopeGuard,
  parseD1ConnectionConfig,
  sanitizeLogPayload,
  validateCloudflareResourceId,
  type D1DatabaseLike,
  type D1PreparedStatementLike,
} from "../src/index.js";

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

describe("Cloudflare D1 adapter & security", () => {
  it("persists pull request transitions once and rejects stale observations", async () => {
    const repo = new D1HivemarkRepository(new WorkerD1BindingExecutor(createSqliteBackedD1Mock()));
    await repo.initialize();
    await checkPullRequestHistory(repo);
    await repo.close();
  });

  it("persists checkpoint verification for the next agent", async () => {
    const repo = new D1HivemarkRepository(new WorkerD1BindingExecutor(createSqliteBackedD1Mock()));
    try { await repo.initialize(); await checkHandoffVerification(repo); } finally { await repo.close(); }
  });

  it("claims only one overlapping task when concurrent agents target different rows", async () => {
    const repo = new D1HivemarkRepository(new WorkerD1BindingExecutor(createSqliteBackedD1Mock()));
    await repo.initialize();
    const ws = await repo.ensureWorkspace({ slug: "scopes", name: "Scopes", vaultPath: "cloudflare-d1://vault" });
    const tasks = [
      ["TASK-001", "apps/*/src/**"],
      ["TASK-002", "apps/web"],
      ["TASK-003", "packages/db"],
    ] as const;
    for (const [id, scope] of tasks) {
      const node = await repo.upsertNode({
        workspaceId: ws.id,
        slug: id.toLowerCase(),
        relPath: `tasks/${id}.md`,
        nodeType: "task",
        title: id,
        contentHash: id,
        frontmatter: { scope: [scope] },
        wordCount: 1,
        mtimeMs: 1,
      });
      await repo.createTask({ workspaceId: ws.id, id, nodeId: node.id, title: id, complexity: "low" });
    }

    const [first, second, disjoint] = await Promise.all(
      tasks.map(([taskId]) =>
        claimNextTaskWithScopeGuard(repo, { workspaceId: ws.id, agentId: taskId, taskId })
      )
    );
    expect([first?.task, second?.task].filter(Boolean)).toHaveLength(1);
    expect(first?.task ? second?.conflicts[0]?.blockedBy : first?.conflicts[0]?.blockedBy)
      .toBe(first?.task?.id ?? second?.task?.id);
    expect(disjoint?.task?.id).toBe("TASK-003");
    await repo.close();
  });

  it("supports atomic claimNextTask, dependency unlock, and token lifecycle", async () => {
    const mockD1 = createSqliteBackedD1Mock();
    const repo = new D1HivemarkRepository(new WorkerD1BindingExecutor(mockD1));
    await repo.initialize();

    const ws = await repo.ensureWorkspace({
      slug: "team",
      name: "Team Vault",
      vaultPath: "cloudflare-d1://vault",
    });

    const node1 = await repo.upsertNode({
      workspaceId: ws.id,
      slug: "task-001",
      relPath: "tasks/TASK-001.md",
      nodeType: "task",
      title: "First Task",
      contentHash: "h1",
      frontmatter: {},
      wordCount: 10,
      mtimeMs: Date.now(),
    });
    const node2 = await repo.upsertNode({
      workspaceId: ws.id,
      slug: "task-002",
      relPath: "tasks/TASK-002.md",
      nodeType: "task",
      title: "Dependent Task",
      contentHash: "h2",
      frontmatter: {},
      wordCount: 10,
      mtimeMs: Date.now(),
    });

    await repo.createTask({
      workspaceId: ws.id,
      id: "TASK-001",
      nodeId: node1.id,
      title: "First Task",
      complexity: "low",
    });
    const t2 = await repo.createTask({
      workspaceId: ws.id,
      id: "TASK-002",
      nodeId: node2.id,
      title: "Dependent Task",
      complexity: "low",
      dependsOnTaskIds: ["TASK-001"],
    });
    expect(t2.status).toBe("backlog");

    // Concurrent claims: only 1st succeeds for TASK-001
    const [claim1, claim2] = await Promise.all([
      repo.claimNextTask({
        workspaceId: ws.id,
        agentId: "agent-a",
        allowedComplexities: ["low"],
      }),
      repo.claimNextTask({
        workspaceId: ws.id,
        agentId: "agent-b",
        allowedComplexities: ["low"],
      }),
    ]);
    const successfulClaims = [claim1, claim2].filter(Boolean);
    expect(successfulClaims).toHaveLength(1);
    expect(successfulClaims[0]!.id).toBe("TASK-001");

    const completed = await repo.completeTask({
      workspaceId: ws.id,
      taskId: "TASK-001",
      agentId: "agent-a",
      evidence: {
        git_commit: { commitSha: "abcdef1" },
        test_output: { command: "pnpm test", exitCode: 0, summary: "all pass" },
      },
    });
    expect(completed.unlockedTaskIds).toEqual(["TASK-002"]);

    // Token creation, verification, revocation, and expiry
    const token = await repo.createWorkspaceToken({
      workspaceId: ws.id,
      name: "ci-agent",
      tokenPrefix: "hmd_agent_abc",
      tokenHash: "hash_123",
      role: "agent",
      createdBy: "admin",
    });
    expect((await repo.verifyWorkspaceTokenHash("hash_123"))?.token.id).toBe(
      token.id
    );
    expect(await repo.revokeWorkspaceToken(ws.id, token.id)).toBe(true);
    expect(await repo.verifyWorkspaceTokenHash("hash_123")).toBeNull();
  });

  it("validates Cloudflare resource IDs against SSRF path injection", () => {
    expect(() =>
      validateCloudflareResourceId("../evil/path", "accountId")
    ).toThrow();
    expect(() =>
      validateCloudflareResourceId("0123456789abcdef0123456789abcdef", "databaseId")
    ).not.toThrow();

    const parsed = parseD1ConnectionConfig(
      "d1://0123456789abcdef0123456789abcdef:secret-token@fedcba9876543210fedcba9876543210"
    );
    expect(parsed?.accountId).toBe("0123456789abcdef0123456789abcdef");
    expect(parsed?.apiToken).toBe("secret-token");
  });

  it("retries transient 503 on HttpD1RestExecutor SELECT queries and scrubs logs", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("busy", { status: 503 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            result: [{ success: true, results: [{ ok: 1 }], meta: { changes: 0 } }],
          }),
          { status: 200 }
        )
      );

    const exec = new HttpD1RestExecutor({
      accountId: "0123456789abcdef0123456789abcdef",
      databaseId: "fedcba9876543210fedcba9876543210",
      apiToken: "cf_token",
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    const rows = await exec.query<{ ok: number }>("SELECT 1 AS ok");
    expect(rows).toEqual([{ ok: 1 }]);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const scrubbed = sanitizeLogPayload({
      authorization: "Bearer super_secret_token_12345",
      nested: { note: "used hmd_agent_abcdefghijklmnop" },
    });
    expect(scrubbed.authorization).toBe("[REDACTED]");
    expect((scrubbed.nested as { note: string }).note).toContain("[REDACTED]");
  });

  it("enforces ownership, releaseLock state-machine, and dependency cleanup on D1", async () => {
    const mockD1 = createSqliteBackedD1Mock();
    const repo = new D1HivemarkRepository(new WorkerD1BindingExecutor(mockD1));
    await repo.initialize();

    const ws = await repo.ensureWorkspace({
      slug: "team2",
      name: "Team Vault 2",
      vaultPath: "cloudflare-d1://vault2",
    });

    const n1 = await repo.upsertNode({
      workspaceId: ws.id,
      slug: "task-001",
      relPath: "tasks/TASK-001.md",
      nodeType: "task",
      title: "Prereq",
      contentHash: "h1",
      frontmatter: {},
      wordCount: 5,
      mtimeMs: Date.now(),
    });
    const n2 = await repo.upsertNode({
      workspaceId: ws.id,
      slug: "task-002",
      relPath: "tasks/TASK-002.md",
      nodeType: "task",
      title: "Downstream",
      contentHash: "h2",
      frontmatter: {},
      wordCount: 5,
      mtimeMs: Date.now(),
    });

    await repo.createTask({
      workspaceId: ws.id,
      id: "TASK-001",
      nodeId: n1.id,
      title: "Prereq",
      complexity: "low",
    });
    await repo.createTask({
      workspaceId: ws.id,
      id: "TASK-002",
      nodeId: n2.id,
      title: "Downstream",
      complexity: "low",
      dependsOnTaskIds: ["TASK-001"],
    });

    // Claim specific task
    const claimed = await repo.claimNextTask({
      workspaceId: ws.id,
      agentId: "agent-a",
      taskId: "TASK-001",
    });
    expect(claimed?.id).toBe("TASK-001");

    // Different agent cannot handoff or complete without force
    await expect(
      repo.handoffTask({
        workspaceId: ws.id,
        taskId: "TASK-001",
        agentId: "agent-b",
        notes: "hijack",
      })
    ).rejects.toThrow(/leased by/i);

    await expect(
      repo.completeTask({
        workspaceId: ws.id,
        taskId: "TASK-001",
        agentId: "agent-b",
        evidence: { notes: "hijack" },
      })
    ).rejects.toThrow(/leased by/i);

    // Owner completes task, then releaseLock on done task must fail
    await repo.completeTask({
      workspaceId: ws.id,
      taskId: "TASK-001",
      agentId: "agent-a",
      evidence: { notes: "done" },
    });
    await expect(
      repo.releaseLock(ws.id, "TASK-001", "agent-a")
    ).rejects.toThrow();

    // Deleting TASK-001 node cleans up task_dependencies so TASK-002 isn't deadlocked
    await repo.deleteNodeByRelPath(ws.id, "tasks/TASK-001.md");
    const depsAfter = await repo.getTaskDependencies(ws.id, "TASK-002");
    expect(depsAfter).toHaveLength(0);
  });
});
