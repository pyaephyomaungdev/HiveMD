import { expect } from "vitest";
import { listTaskActivityEvents, type HivemarkRepository } from "../src/index.js";

export async function checkPullRequestHistory(repo: HivemarkRepository) {
  const workspace = await repo.ensureWorkspace({ slug: `history-${crypto.randomUUID()}`, name: "History", vaultPath: "/history" });
  const log = await repo.appendLog({ workspaceId: workspace.id, taskId: "TASK-001", agentId: "agent", action: "task.pull_request_linked", payload: { url: "https://github.com/example/repo/pull/1" } });
  const headSha = "a".repeat(40);
  const mergeSha = "b".repeat(40);
  const first = { status: "open", ci: "failed", review: "needed", headSha, checkedAt: "2026-01-01T00:00:00.000Z" } as const;
  const passed = { ...first, ci: "passed", review: "approval_recorded", checkedAt: "2026-01-01T00:01:00.000Z" } as const;
  const merged = { status: "merged", ci: "passed", headSha, mergeSha, checkedAt: "2026-01-01T00:02:00.000Z" } as const;
  await repo.savePullRequestSnapshot(workspace.id, log.id, first);
  await repo.savePullRequestSnapshot(workspace.id, log.id, { ...first, checkedAt: "2026-01-01T00:00:30.000Z" });
  await repo.savePullRequestSnapshot(workspace.id, log.id, passed);
  await repo.savePullRequestSnapshot(workspace.id, log.id, merged);
  await repo.savePullRequestSnapshot(workspace.id, log.id, first);
  const events = (await listTaskActivityEvents(repo, workspace.id, "TASK-001")).filter((event) => event.pullRequest);
  expect(events).toHaveLength(3);
  expect(events[0].pullRequest?.snapshot).toEqual(merged);
  expect(events[1].pullRequest?.previous?.ci).toBe("failed");
  expect(events[1].pullRequest?.snapshot).toEqual(passed);
  expect(events[2].pullRequest?.snapshot).toEqual(first);
}
