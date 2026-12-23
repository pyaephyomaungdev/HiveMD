import { getTableName } from "drizzle-orm";
import { getTableConfig } from "drizzle-orm/pg-core";
import type pg from "pg";
import { describe, expect, it } from "vitest";
import {
  agentLogs,
  apiTokens,
  createHivemdDb,
  edges,
  modelCatalog,
  nodes,
  taskDependencies,
  tasks,
  workspaceTokens,
  workspaces,
} from "../src/index.js";
import { bootstrapPostgresSchema } from "../src/pg/bootstrap.js";

describe("pg-schema & factory", () => {
  it("exposes all 8 PostgreSQL Drizzle tables", () => {
    expect(getTableName(workspaces)).toBe("workspaces");
    expect(getTableName(nodes)).toBe("nodes");
    expect(getTableName(edges)).toBe("edges");
    expect(getTableName(tasks)).toBe("tasks");
    expect(getTableName(taskDependencies)).toBe("task_dependencies");
    expect(getTableName(agentLogs)).toBe("agent_logs");
    expect(getTableName(modelCatalog)).toBe("model_catalog");
    expect(getTableName(apiTokens)).toBe("api_tokens");
  });

  it("creates every table and column the Drizzle schema declares", async () => {
    const statements: string[] = [];
    const client = {
      query: async (text: string) => {
        statements.push(text);
        return { rows: [] };
      },
      release: () => undefined,
    };
    const pool = {
      query: async () => ({ rows: [{ count: 0 }] }),
      connect: async () => client,
    };
    await bootstrapPostgresSchema(pool as unknown as pg.Pool);

    for (const table of [
      workspaces,
      nodes,
      edges,
      tasks,
      taskDependencies,
      agentLogs,
      modelCatalog,
      workspaceTokens,
      apiTokens,
    ]) {
      const { name, columns, indexes } = getTableConfig(table);
      const ddl = statements.find((s) => s.startsWith(`CREATE TABLE IF NOT EXISTS ${name} (`));
      expect(ddl, name).toBeDefined();
      const created = [...ddl!.matchAll(/^\s+([a-z_]+) (?:uuid|text|timestamptz|jsonb|integer|bigint|double)/gm)]
        .map((match) => match[1]!);
      expect(created.sort(), name).toEqual(columns.map((column) => column.name).sort());
      for (const index of indexes) {
        expect(statements.join("\n")).toContain(` ${index.config.name} ON ${name} `);
      }
    }
  });

  it("selects the Postgres adapter for postgres:// URLs", async () => {
    // Port 1 refuses connections, so reaching Postgres is what proves the choice.
    await expect(
      createHivemdDb({ databaseUrl: "postgresql://hivemd:hivemd@127.0.0.1:1/hivemd" })
    ).rejects.toThrow(/ECONNREFUSED/);
  });
});
