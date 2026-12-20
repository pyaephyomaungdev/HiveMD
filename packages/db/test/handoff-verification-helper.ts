import { expect } from "vitest";
import { findTaskCheckpoint, listTaskCheckpoints, recordRemoteCommitVerification, type HivemarkRepository } from "../src/index.js";

export async function checkHandoffVerification(repo: HivemarkRepository) {
  const workspace = await repo.ensureWorkspace({ slug: `handoff-${crypto.randomUUID()}`, name: "Handoff", vaultPath: "/handoff" });
  const checkpoint = await repo.appendLog({ workspaceId: workspace.id, taskId: "TASK-001", agentId: "agent-a", action: "task.progress", payload: { stage: "testing", summary: "Prepared change", next_step: "Rerun checks", context: { blocker: "CI failed", references: ["notes.md"] }, git: { commit_sha: "a".repeat(40), published_branch: "handoff/task", dirty: false } } });
  const other = await repo.appendLog({ workspaceId: workspace.id, taskId: "TASK-002", agentId: "agent-a", action: "task.progress", payload: { stage: "reading", summary: "Other task", next_step: "Read" } });
  const saved = await recordRemoteCommitVerification(repo, workspace.id, "TASK-001", checkpoint.id, { status: "verified", repository: "example/repo", branch: "handoff/task", commitSha: "a".repeat(40), headSha: "b".repeat(40) }, "agent-b");
  expect(saved.checkedAt).toEqual(expect.any(String));
  expect(saved.checkedBy).toBe("agent-b");
  const [found] = await listTaskCheckpoints(repo, workspace.id, "TASK-001");
  expect(found).toMatchObject({ id: checkpoint.id, context: { blocker: "CI failed" }, remoteVerification: saved });
  expect(await findTaskCheckpoint(repo, workspace.id, "TASK-001", checkpoint.id)).toMatchObject({ remoteVerification: saved });
  expect(await findTaskCheckpoint(repo, workspace.id, "TASK-002", other.id)).not.toHaveProperty("remoteVerification");
}
