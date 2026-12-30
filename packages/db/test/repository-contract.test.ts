import { CircularDependencyError } from "@hivemd/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  D1HivemdRepository,
  PostgresHivemdRepository,
  SqliteHivemdRepository,
  WorkerD1BindingExecutor,
  claimNextTaskWithScopeGuard,
  type HivemdRepository,
  type TaskRecord,
} from "../src/index.js";
import { createSqliteBackedD1Mock } from "./d1-mock.js";

/**
 * Behaviour every storage adapter must share. Add a case here, not in an
 * adapter's own test file, unless it is about that database alone.
 *
 * PostgreSQL runs when HIVEMD_TEST_POSTGRES_URL is set (it always is in CI).
 */
const postgresUrl = process.env.HIVEMD_TEST_POSTGRES_URL;

const adapters: Array<{
  name: string;
  skip?: boolean;
  open: () => Promise<HivemdRepository>;
}> = [
  { name: "sqlite", open: async () => new SqliteHivemdRepository(":memory:") },
  {
    name: "d1",
    open: async () => {
      const repo = new D1HivemdRepository(
        new WorkerD1BindingExecutor(createSqliteBackedD1Mock())
      );
      await repo.initialize();
      return repo;
    },
  },
  {
    name: "postgres",
    skip: !postgresUrl,
    open: async () => {
      const repo = new PostgresHivemdRepository(postgresUrl!);
      await repo.initialize();
      return repo;
    },
  },
];

const EVIDENCE = {
  git_commit: { commitSha: "abc1234", subject: "feat: finish" },
  test_output: { command: "pnpm test", exitCode: 0, summary: "5 passed" },
};

for (const adapter of adapters) {
  describe.skipIf(adapter.skip)(`HivemdRepository contract: ${adapter.name}`, () => {
    let repo: HivemdRepository;
    let workspaceId: string;

    beforeEach(async () => {
      repo = await adapter.open();
      // Postgres keeps its data between tests, so each test gets a workspace.
      const workspace = await repo.ensureWorkspace({
        slug: `contract-${crypto.randomUUID()}`,
        name: "Contract",
        vaultPath: "/contract",
      });
      workspaceId = workspace.id;
    });

    afterEach(async () => {
      await repo.close();
    });

    async function addNode(slug: string, relPath: string, frontmatter = {}) {
      return repo.upsertNode({
        workspaceId,
        slug,
        relPath,
        nodeType: relPath.startsWith("tasks/") ? "task" : "knowledge",
        title: slug,
        contentHash: slug,
        frontmatter,
        wordCount: 10,
        mtimeMs: 1_700_000_000_123,
      });
    }

    async function addTask(
      id: string,
      options: { dependsOn?: string[]; complexity?: "low" | "medium" | "high"; scope?: string[] } = {}
    ): Promise<TaskRecord> {
      const node = await addNode(
        id.toLowerCase(),
        `tasks/${id}.md`,
        options.scope ? { scope: options.scope } : {}
      );
      return repo.createTask({
        workspaceId,
        id,
        nodeId: node.id,
        title: id,
        complexity: options.complexity ?? "low",
        dependsOnTaskIds: options.dependsOn,
      });
    }

    const claim = (agentId: string, taskId?: string) =>
      repo.claimNextTask({ workspaceId, agentId, taskId, leaseTtlMinutes: 30 });

    it("returns the same workspace for the same slug", async () => {
      const input = { slug: `same-${crypto.randomUUID()}`, name: "Same", vaultPath: "/same" };
      const first = await repo.ensureWorkspace(input);
      expect((await repo.ensureWorkspace(input)).id).toBe(first.id);
      expect((await repo.getWorkspaceBySlug(input.slug))?.id).toBe(first.id);
      expect(await repo.getWorkspaceBySlug("does-not-exist")).toBeNull();
    });

    it("round-trips and updates notes", async () => {
      const created = await addNode("auth", "knowledge/auth.md", { tags: ["a"], nested: { n: 1 } });
      expect(created.frontmatter).toEqual({ tags: ["a"], nested: { n: 1 } });
      expect(created.mtimeMs).toBe(1_700_000_000_123);
      expect(created.updatedAt).toBeInstanceOf(Date);

      const updated = await addNode("auth", "knowledge/auth.md", { tags: ["b"] });
      expect(updated.id).toBe(created.id);
      expect((await repo.getNodeBySlug(workspaceId, "auth"))?.frontmatter).toEqual({ tags: ["b"] });

      await repo.deleteNodeByRelPath(workspaceId, "knowledge/auth.md");
      expect(await repo.getNodeByRelPath(workspaceId, "knowledge/auth.md")).toBeNull();
    });

    it("walks links one and two hops out, with phantoms for missing notes", async () => {
      const a = await addNode("a", "knowledge/a.md");
      const b = await addNode("b", "knowledge/b.md");
      await addNode("c", "knowledge/c.md");
      await repo.replaceNodeEdges({
        workspaceId,
        sourceNodeId: a.id,
        edges: [
          { targetSlug: "b", edgeType: "wikilink" },
          { targetSlug: "missing", edgeType: "wikilink" },
        ],
      });
      await repo.replaceNodeEdges({
        workspaceId,
        sourceNodeId: b.id,
        edges: [{ targetSlug: "c", edgeType: "wikilink" }],
      });

      const near = await repo.getSubgraph(workspaceId, "a", 1);
      expect(near.nodes.map((n) => n.slug).sort()).toEqual(["a", "b", "missing"]);
      expect(near.nodes.find((n) => n.slug === "missing")?.nodeType).toBe("phantom");
      const far = await repo.getSubgraph(workspaceId, "a", 2);
      expect(far.nodes.map((n) => n.slug).sort()).toEqual(["a", "b", "c", "missing"]);
    });

    it("numbers tasks and unlocks a dependent when its dependency is done", async () => {
      expect(await repo.nextTaskId(workspaceId)).toBe("TASK-001");
      expect((await addTask("TASK-001")).status).toBe("ready");
      expect((await addTask("TASK-002", { dependsOn: ["TASK-001"] })).status).toBe("backlog");
      expect(await repo.nextTaskId(workspaceId)).toBe("TASK-003");
      expect(await repo.getTaskDependencies(workspaceId, "TASK-002")).toEqual(["TASK-001"]);

      const claimed = await claim("agent-a");
      expect(claimed).toMatchObject({ id: "TASK-001", status: "claimed", assignee: "agent-a" });
      expect(claimed!.leaseExpiresAt!.getTime()).toBeGreaterThan(Date.now());
      expect(await claim("agent-b")).toBeNull();

      const done = await repo.completeTask({
        workspaceId,
        taskId: "TASK-001",
        agentId: "agent-a",
        evidence: EVIDENCE,
      });
      expect(done.task).toMatchObject({ status: "done", evidence: EVIDENCE });
      expect(done.unlockedTaskIds).toEqual(["TASK-002"]);
      expect((await repo.getTask(workspaceId, "TASK-002"))?.status).toBe("ready");
    });

    it("rejects dependency cycles", async () => {
      const first = await addTask("TASK-001");
      await addTask("TASK-002", { dependsOn: ["TASK-001"] });
      await expect(
        repo.upsertTaskFromMarkdown({
          workspaceId,
          id: "TASK-001",
          nodeId: first.nodeId,
          title: "TASK-001",
          status: "ready",
          complexity: "low",
          preferredModel: null,
          resolvedModel: null,
          clusterSlug: null,
          assignee: null,
          dependsOnTaskIds: ["TASK-002"],
          evidenceRequired: ["git_commit"],
        })
      ).rejects.toThrow(CircularDependencyError);
    });

    it("gives one task to exactly one of several concurrent agents", async () => {
      await addTask("TASK-001");
      const results = await Promise.all(["a", "b", "c", "d"].map((agent) => claim(agent)));
      expect(results.filter(Boolean)).toHaveLength(1);
    });

    it("does not let concurrent agents claim overlapping scopes", async () => {
      await addTask("TASK-001", { scope: ["apps/*/src/**"] });
      await addTask("TASK-002", { scope: ["apps/web"] });
      await addTask("TASK-003", { scope: ["packages/db"] });
      const [first, second, separate] = await Promise.all(
        ["TASK-001", "TASK-002", "TASK-003"].map((taskId) =>
          claimNextTaskWithScopeGuard(repo, { workspaceId, agentId: taskId, taskId })
        )
      );
      expect([first?.task, second?.task].filter(Boolean)).toHaveLength(1);
      expect(separate?.task?.id).toBe("TASK-003");
    });

    it("skips excluded tasks, even when one is asked for by ID", async () => {
      await addTask("TASK-001");
      await addTask("TASK-002");
      const input = { workspaceId, agentId: "a", excludeTaskIds: ["task-001"] };
      expect((await claimNextTaskWithScopeGuard(repo, { ...input, taskId: "TASK-001" })).task).toBeNull();
      expect((await claimNextTaskWithScopeGuard(repo, input)).task?.id).toBe("TASK-002");
      expect((await repo.getTask(workspaceId, "TASK-001"))?.status).toBe("ready");
    });

    it("only claims complexities the model is allowed to take", async () => {
      await addTask("TASK-001", { complexity: "high" });
      const input = { workspaceId, agentId: "a" };
      expect(await repo.claimNextTask({ ...input, allowedComplexities: ["low"] })).toBeNull();
      expect((await repo.claimNextTask({ ...input, allowedComplexities: ["high"] }))?.id).toBe("TASK-001");
    });

    it("renews a lease for its holder only, and reaps it once expired", async () => {
      await addTask("TASK-001");
      const claimed = await claim("agent-a");
      const renew = (agentId: string) =>
        repo.renewLease({ workspaceId, taskId: "TASK-001", agentId, leaseTtlMinutes: 120 });
      await expect(renew("agent-b")).rejects.toThrow(/held by/);
      const renewed = await renew("agent-a");
      expect(renewed.leaseExpiresAt!.getTime()).toBeGreaterThan(claimed!.leaseExpiresAt!.getTime());

      expect(await repo.reapExpiredLocks(workspaceId)).toEqual([]);
      const later = new Date(Date.now() + 121 * 60_000);
      expect(await repo.reapExpiredLocks(workspaceId, later)).toEqual(["TASK-001"]);
      expect(await repo.getTask(workspaceId, "TASK-001")).toMatchObject({
        status: "ready",
        assignee: null,
        leaseExpiresAt: null,
      });
    });

    it("hands a task off and releases a lock", async () => {
      await addTask("TASK-001");
      await claim("agent-a");
      const handedOff = await repo.handoffTask({
        workspaceId,
        taskId: "TASK-001",
        agentId: "agent-a",
        nextComplexity: "high",
        notes: "Needs a deeper look",
      });
      expect(handedOff).toMatchObject({ status: "ready", complexity: "high", assignee: null });

      await claim("agent-b");
      expect(await repo.releaseLock(workspaceId, "TASK-001", "agent-b")).toMatchObject({
        status: "ready",
        assignee: null,
      });
    });

    it("refuses to complete a task held by somebody else", async () => {
      await addTask("TASK-001");
      await claim("agent-a");
      await expect(
        repo.completeTask({ workspaceId, taskId: "TASK-001", agentId: "agent-b", evidence: EVIDENCE })
      ).rejects.toThrow();
      expect((await repo.getTask(workspaceId, "TASK-001"))?.status).toBe("claimed");
    });

    it("filters tasks", async () => {
      await addTask("TASK-001");
      await addTask("TASK-002", { complexity: "high" });
      await claim("agent-a", "TASK-002");
      const ids = async (filter: Parameters<HivemdRepository["listTasks"]>[1]) =>
        (await repo.listTasks(workspaceId, filter)).map((t) => t.id).sort();
      expect(await ids(undefined)).toEqual(["TASK-001", "TASK-002"]);
      expect(await ids({ status: "ready" })).toEqual(["TASK-001"]);
      expect(await ids({ complexity: "high" })).toEqual(["TASK-002"]);
      expect(await ids({ assignee: "agent-a" })).toEqual(["TASK-002"]);
    });

    it("stores and filters logs", async () => {
      await repo.appendLog({ workspaceId, taskId: "TASK-001", agentId: "a", action: "x", payload: { n: 1 } });
      await repo.appendLog({ workspaceId, taskId: "TASK-002", agentId: "b", action: "y", payload: {} });
      const logs = await repo.listLogs(workspaceId, { taskId: "TASK-001" });
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({ agentId: "a", action: "x", payload: { n: 1 } });
      expect(await repo.listLogs(workspaceId, { limit: 1 })).toHaveLength(1);
    });

    it("verifies, expires and revokes access tokens", async () => {
      const tokenHash = crypto.randomUUID();
      const expiresAt = new Date(Date.now() + 60_000);
      const token = await repo.createWorkspaceToken({
        workspaceId,
        name: "ci",
        tokenPrefix: "hmd_agent_abc",
        tokenHash,
        role: "agent",
        createdBy: "admin",
        expiresAt,
      });
      expect((await repo.verifyWorkspaceTokenHash(tokenHash))?.token.id).toBe(token.id);
      const afterExpiry = new Date(expiresAt.getTime() + 1);
      expect(await repo.verifyWorkspaceTokenHash(tokenHash, afterExpiry)).toBeNull();
      expect(await repo.revokeWorkspaceToken(workspaceId, token.id)).toBe(true);
      expect(await repo.verifyWorkspaceTokenHash(tokenHash)).toBeNull();
      expect((await repo.listWorkspaceTokens(workspaceId))[0]?.revokedAt).toBeInstanceOf(Date);
    });

    it("keeps workspaces apart", async () => {
      await addTask("TASK-001");
      const other = await repo.ensureWorkspace({
        slug: `other-${crypto.randomUUID()}`,
        name: "Other",
        vaultPath: "/other",
      });
      expect(await repo.listTasks(other.id)).toEqual([]);
      expect(await repo.getTask(other.id, "TASK-001")).toBeNull();
      expect(await repo.claimNextTask({ workspaceId: other.id, agentId: "a" })).toBeNull();
    });
  });
}
