import { getTableName } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  agentLogs,
  apiTokens,
  createHivemarkDb,
  edges,
  modelCatalog,
  nodes,
  taskDependencies,
  tasks,
  workspaces,
} from "../src/index.js";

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

  it("selects Postgres adapter when DATABASE_URL is postgres://", async () => {
    const repo = await createHivemarkDb({
      databaseUrl: "postgresql://hivemark:hivemark@localhost:5432/hivemark",
    });
    expect(repo.dialect).toBe("postgres");
    await repo.close();
  });
});
