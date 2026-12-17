import { describe, expect, it } from "vitest";
import {
  SqliteHivemarkRepository,
  claimNextTaskWithScopeGuard,
  describeScopeConflicts,
} from "../src/index.js";

async function setup() {
  const repo = new SqliteHivemarkRepository(":memory:");
  const ws = await repo.ensureWorkspace({ slug: "demo", name: "Demo", vaultPath: "/tmp/demo" });
  const addTask = async (id: string, scope?: string[]) => {
    const node = await repo.upsertNode({
      workspaceId: ws.id,
      slug: id.toLowerCase(),
      relPath: `tasks/${id}.md`,
      nodeType: "task",
      title: id,
      contentHash: id,
      frontmatter: scope ? { id, title: id, scope } : { id, title: id },
      wordCount: 1,
      mtimeMs: 1,
    });
    return repo.createTask({
      workspaceId: ws.id,
      id,
      nodeId: node.id,
      title: id,
      complexity: "low",
      status: "ready",
    });
  };
  return { repo, ws, addTask };
}

describe("claimNextTaskWithScopeGuard", () => {
  it("skips ready tasks whose scope overlaps an active task", async () => {
    const { repo, ws, addTask } = await setup();
    await addTask("TASK-001", ["apps/web/**"]);
    await addTask("TASK-002", ["apps/web/src/App.tsx"]);
    await addTask("TASK-003", ["packages/db"]);
    await addTask("TASK-004");

    const a = await claimNextTaskWithScopeGuard(repo, { workspaceId: ws.id, agentId: "a" });
    expect(a.task?.id).toBe("TASK-001");
    expect(a.scope).toEqual(["apps/web/**"]);

    const b = await claimNextTaskWithScopeGuard(repo, { workspaceId: ws.id, agentId: "b" });
    expect(b.task?.id).toBe("TASK-003");
    expect(b.conflicts.map((c) => c.taskId)).toEqual(["TASK-002"]);
    expect(describeScopeConflicts(b.conflicts)).toContain("TASK-002 blocked by TASK-001 (a)");

    // Unscoped tasks are never blocked.
    const c = await claimNextTaskWithScopeGuard(repo, { workspaceId: ws.id, agentId: "c" });
    expect(c.task?.id).toBe("TASK-004");

    const d = await claimNextTaskWithScopeGuard(repo, { workspaceId: ws.id, agentId: "d" });
    expect(d.task).toBeNull();

    // Explicitly requesting a blocked task is refused with the reason.
    const e = await claimNextTaskWithScopeGuard(repo, {
      workspaceId: ws.id,
      agentId: "e",
      taskId: "TASK-002",
    });
    expect(e.task).toBeNull();
    expect(e.conflicts[0]?.blockedBy).toBe("TASK-001");

    // Releasing the holder frees the path.
    await repo.releaseLock(ws.id, "TASK-001", "a");
    const f = await claimNextTaskWithScopeGuard(repo, {
      workspaceId: ws.id,
      agentId: "f",
      taskId: "TASK-002",
    });
    expect(f.task?.id).toBe("TASK-002");
    await repo.close();
  });

  it("backs off when a rival claimed an overlapping task first", async () => {
    const { repo, ws, addTask } = await setup();
    await addTask("TASK-010", ["docs"]);
    await addTask("TASK-011", ["docs/api.md"]);
    await addTask("TASK-012", ["src"]);

    // Simulate a concurrent agent: TASK-011 is claimed directly (bypassing the
    // guard), and the guard picks TASK-010, which overlaps and was claimed later.
    const rival = await repo.claimNextTask({
      workspaceId: ws.id,
      agentId: "rival",
      taskId: "TASK-011",
    });
    expect(rival?.id).toBe("TASK-011");
    await new Promise((r) => setTimeout(r, 5));

    const realClaim = repo.claimNextTask.bind(repo);
    let first = true;
    repo.claimNextTask = async (input) => {
      // First attempt: pretend the pre-check missed the rival.
      if (first) {
        first = false;
        return realClaim({ ...input, excludeTaskIds: [], taskId: "TASK-010" });
      }
      return realClaim(input);
    };

    const res = await claimNextTaskWithScopeGuard(repo, { workspaceId: ws.id, agentId: "me" });
    expect(res.task?.id).toBe("TASK-012");
    expect((await repo.getTask(ws.id, "TASK-010"))?.status).toBe("ready");
    const logs = await repo.listLogs(ws.id, { taskId: "TASK-010" });
    expect(logs.map((l) => l.action)).toContain("task.scope_conflict");
    await repo.close();
  });
});
