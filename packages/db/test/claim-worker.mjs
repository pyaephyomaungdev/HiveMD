import { SqliteHivemarkRepository } from "../dist/index.js";

const [, , dbPath, workspaceId, agentId] = process.argv;

if (!dbPath || !workspaceId || !agentId) {
  console.error("Missing args");
  process.exit(1);
}

const repo = new SqliteHivemarkRepository(dbPath);
try {
  const claimed = await repo.claimNextTask({
    workspaceId,
    agentId,
    resolvedModel: `${agentId}-model`,
  });
  console.log(JSON.stringify({ agentId, claimedId: claimed ? claimed.id : null }));
} finally {
  await repo.close();
}
