import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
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
  });
});
