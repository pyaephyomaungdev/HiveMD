import { describe, expect, it, vi } from "vitest";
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
    await addTask("TASK-001", ["apps/*/src/**"]);
    await addTask("TASK-002", ["apps/web"]);
    await addTask("TASK-003", ["packages/db"]);
    await addTask("TASK-004");

    const a = await claimNextTaskWithScopeGuard(repo, { workspaceId: ws.id, agentId: "a" });
    expect(a.task?.id).toBe("TASK-001");
    expect(a.scope).toEqual(["apps/*/src/**"]);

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

  it("refuses an overlapping claim even when both requests use the same timestamp", async () => {
    const { repo, ws, addTask } = await setup();
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now());
    try {
      await addTask("TASK-001", ["docs"]);
      await addTask("TASK-002", ["docs/api.md"]);
      await addTask("TASK-003", ["src"]);

      const claim = repo.claimNextTask.bind(repo);
      const started = Promise.withResolvers<void>();
      const proceed = Promise.withResolvers<void>();
      repo.claimNextTask = async (input) => {
        if (input.agentId === "delayed") {
          started.resolve();
          await proceed.promise;
        }
        return claim(input);
      };

      const delayed = claimNextTaskWithScopeGuard(repo, {
        workspaceId: ws.id,
        agentId: "delayed",
      });
      await started.promise;
      const first = await claimNextTaskWithScopeGuard(repo, {
        workspaceId: ws.id,
        agentId: "first",
        taskId: "TASK-002",
      }).finally(() => proceed.resolve());

      expect(first.task?.id).toBe("TASK-002");
      const result = await delayed;
      expect(result.task?.id).toBe("TASK-003");
      expect(result.conflicts[0]).toMatchObject({ taskId: "TASK-001", blockedBy: "TASK-002" });
      expect((await repo.getTask(ws.id, "TASK-001"))?.status).toBe("ready");
      const logs = await repo.listLogs(ws.id, { taskId: "TASK-001" });
      expect(logs.map((log) => log.action)).toEqual(["task.created"]);
    } finally {
      clock.mockRestore();
      await repo.close();
    }
  });

  it("rechecks a scope edited between preflight and the claim", async () => {
    const { repo, ws, addTask } = await setup();
    try {
      await addTask("TASK-001", ["docs"]);
      await addTask("TASK-002", ["src"]);
      await claimNextTaskWithScopeGuard(repo, { workspaceId: ws.id, agentId: "first", taskId: "TASK-001" });
      const node = (await repo.getNodeBySlug(ws.id, "task-002"))!;
      const claim = repo.claimNextTask.bind(repo);
      repo.claimNextTask = async (input) => {
        await repo.upsertNode({ ...node, frontmatter: { scope: ["docs/api.md"] } });
        return claim(input);
      };

      const result = await claimNextTaskWithScopeGuard(repo, {
        workspaceId: ws.id,
        agentId: "second",
        taskId: "TASK-002",
      });
      expect(result.task).toBeNull();
      expect(result.conflicts[0]).toMatchObject({ taskId: "TASK-002", blockedBy: "TASK-001" });
      expect((await repo.getTask(ws.id, "TASK-002"))?.status).toBe("ready");
    } finally {
      await repo.close();
    }
  });
});
