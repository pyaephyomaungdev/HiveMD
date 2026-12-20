import { describe, it } from "vitest";
import { PostgresHivemarkRepository } from "../src/pg/adapter.js";
import { checkPullRequestHistory } from "./pull-request-history-helper.js";

const databaseUrl = process.env.HIVEMD_TEST_POSTGRES_URL;
describe.skipIf(!databaseUrl)("PostgreSQL pull request history", () => {
  it("persists transitions once and rejects stale observations", async () => {
    const repo = new PostgresHivemarkRepository(databaseUrl!);
    try {
      await checkPullRequestHistory(repo);
    } finally {
      await repo.close();
    }
  });
});
