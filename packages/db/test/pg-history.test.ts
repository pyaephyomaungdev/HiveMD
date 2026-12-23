import { checkHandoffVerification } from "./handoff-verification-helper.js";
import { describe, it } from "vitest";
import { PostgresHivemdRepository } from "../src/pg/adapter.js";
import { checkPullRequestHistory } from "./pull-request-history-helper.js";

const databaseUrl = process.env.HIVEMD_TEST_POSTGRES_URL;
describe.skipIf(!databaseUrl)("PostgreSQL pull request history", () => {
  it("persists checkpoint verification for the next agent", async () => {
    const repo = new PostgresHivemdRepository(databaseUrl!);
    try { await repo.initialize(); await checkHandoffVerification(repo); } finally { await repo.close(); }
  });

  it("persists transitions once and rejects stale observations", async () => {
    const repo = new PostgresHivemdRepository(databaseUrl!);
    try {
      await repo.initialize();
      await checkPullRequestHistory(repo);
    } finally {
      await repo.close();
    }
  });
});
