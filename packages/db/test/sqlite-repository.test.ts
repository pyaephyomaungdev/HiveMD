import { checkHandoffVerification } from "./handoff-verification-helper.js";
import { checkPullRequestHistory } from "./pull-request-history-helper.js";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { CircularDependencyError } from "@hivemark/core";
import { SqliteHivemarkRepository, createHivemarkDb } from "../src/index.js";

const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((d) => rm(d, { recursive: true, force: true }))
  );
});

function runWorker(
  workerPath: string,
  dbPath: string,
  workspaceId: string,
  agentId: string
): Promise<{ agentId: string; claimedId: string | null }> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [workerPath, dbPath, workspaceId, agentId],
      { stdio: ["ignore", "pipe", "pipe"] }
    );
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => {
      stdout += String(d);
    });
    child.stderr.on("data", (d) => {
      stderr += String(d);
    });
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(`Worker ${agentId} exited ${code}: ${stderr}`));
        return;
      }
      resolve(JSON.parse(stdout.trim()) as { agentId: string; claimedId: string | null });
    });
  });
}

describe("SqliteHivemarkRepository", () => {
  it("persists pull request transitions once and rejects stale observations", async () => {
    const repo = new SqliteHivemarkRepository(":memory:");
    await checkPullRequestHistory(repo);
    await repo.close();
  });

  it("persists checkpoint verification for the next agent", async () => {
    const repo = new SqliteHivemarkRepository(":memory:");
    try { await checkHandoffVerification(repo); } finally { await repo.close(); }
  });

  it("defaults createHivemarkDb to embedded SQLite inside .hivemark/hivemark.db", async () => {
    const vault = await makeTempDir("hm-factory-");
    const repo = await createHivemarkDb({ vaultPath: vault });
    expect(repo.dialect).toBe("sqlite");
    const ws = await repo.ensureWorkspace({
      slug: "local",
      name: "Local Vault",
      vaultPath: vault,
    });
    expect(ws.slug).toBe("local");
    await repo.close();
  });

  it("builds graph nodes, phantom targets, and 1-hop / 2-hop subgraphs", async () => {
    const repo = new SqliteHivemarkRepository(":memory:");
    const ws = await repo.ensureWorkspace({
      slug: "demo",
      name: "Demo",
      vaultPath: "/tmp/demo",
    });

    const cluster = await repo.upsertNode({
      workspaceId: ws.id,
      slug: "module-auth",
      relPath: "clusters/module-auth.md",
      nodeType: "cluster",
      title: "Auth Module",
      contentHash: "h1",
      frontmatter: {},
      wordCount: 20,
      mtimeMs: 1000,
    });

    const doc = await repo.upsertNode({
      workspaceId: ws.id,
      slug: "auth-schema",
      relPath: "knowledge/auth-schema.md",
      nodeType: "knowledge",
      title: "Auth Schema",
      contentHash: "h2",
      frontmatter: {},
      wordCount: 40,
      mtimeMs: 1000,
    });

    const taskNode = await repo.upsertNode({
      workspaceId: ws.id,
      slug: "task-042",
      relPath: "tasks/TASK-042.md",
      nodeType: "task",
      title: "Move validation",
      contentHash: "h3",
      frontmatter: {},
      wordCount: 30,
      mtimeMs: 1000,
    });

    await repo.replaceNodeEdges({
      workspaceId: ws.id,
      sourceNodeId: taskNode.id,
      edges: [
        { targetSlug: "module-auth", edgeType: "cluster" },
        { targetSlug: "auth-schema", edgeType: "related_doc" },
        { targetSlug: "missing-doc", edgeType: "wikilink" },
      ],
    });
    await repo.replaceNodeEdges({
      workspaceId: ws.id,
      sourceNodeId: cluster.id,
      edges: [{ targetSlug: "auth-schema", edgeType: "wikilink" }],
    });

    const depth1 = await repo.getSubgraph(ws.id, "task-042", 1);
    const slugs1 = depth1.nodes.map((n) => n.slug);
    expect(slugs1).toContain("task-042");
    expect(slugs1).toContain("module-auth");
    expect(slugs1).toContain("auth-schema");
    expect(slugs1).toContain("missing-doc");
    expect(depth1.nodes.find((n) => n.slug === "missing-doc")?.nodeType).toBe(
      "phantom"
    );
    expect(doc.id).toBeTruthy();

    await repo.close();
  });

  it("enforces dependency state machine, cycle rejection, and stale lock reaping", async () => {
    const repo = new SqliteHivemarkRepository(":memory:");
    const ws = await repo.ensureWorkspace({
      slug: "demo",
      name: "Demo",
      vaultPath: "/tmp/demo",
    });

    const n1 = await repo.upsertNode({
      workspaceId: ws.id,
      slug: "task-001",
      relPath: "tasks/TASK-001.md",
      nodeType: "task",
      title: "Task 1",
      contentHash: "1",
      frontmatter: {},
      wordCount: 10,
      mtimeMs: 1,
    });
    const n2 = await repo.upsertNode({
      workspaceId: ws.id,
      slug: "task-002",
      relPath: "tasks/TASK-002.md",
      nodeType: "task",
      title: "Task 2",
      contentHash: "2",
      frontmatter: {},
      wordCount: 10,
      mtimeMs: 1,
    });

    const t1 = await repo.createTask({
      workspaceId: ws.id,
      nodeId: n1.id,
      title: "Task 1",
      complexity: "low",
    });
    const t2 = await repo.createTask({
      workspaceId: ws.id,
      nodeId: n2.id,
      title: "Task 2",
      complexity: "medium",
      dependsOnTaskIds: [t1.id],
    });

    expect(t1.id).toBe("TASK-001");
    expect(t1.status).toBe("ready");
    expect(t2.id).toBe("TASK-002");
    expect(t2.status).toBe("backlog");

    // Cycle check
    await expect(
      repo.upsertTaskFromMarkdown({
        workspaceId: ws.id,
        id: "TASK-001",
        nodeId: n1.id,
        title: "Task 1",
        status: "ready",
        complexity: "low",
        preferredModel: null,
        resolvedModel: null,
        clusterSlug: null,
        assignee: null,
        dependsOnTaskIds: ["TASK-002"],
        evidenceRequired: ["git_commit", "test_output"],
      })
    ).rejects.toThrow(CircularDependencyError);

    // Claim TASK-001
    const claimed = await repo.claimNextTask({
      workspaceId: ws.id,
      agentId: "antigravity",
      resolvedModel: "gemini-2.5-flash",
      leaseTtlMinutes: 30,
    });
    expect(claimed?.id).toBe("TASK-001");

    // Reap expired lease (simulate 31 minutes in the future)
    const future = new Date(Date.now() + 31 * 60_000);
    const reaped = await repo.reapExpiredLocks(ws.id, future);
    expect(reaped).toEqual(["TASK-001"]);

    // Claim again and handoff
    await repo.claimNextTask({
      workspaceId: ws.id,
      agentId: "cursor-grok",
    });
    const handedOff = await repo.handoffTask({
      workspaceId: ws.id,
      taskId: "TASK-001",
      agentId: "cursor-grok",
      nextComplexity: "high",
      notes: "Needs deeper refactor",
    });
    expect(handedOff.status).toBe("ready");
    expect(handedOff.complexity).toBe("high");

    // Re-claim and complete -> should unlock TASK-002
    await repo.claimNextTask({
      workspaceId: ws.id,
      agentId: "claude-code",
    });
    const completed = await repo.completeTask({
      workspaceId: ws.id,
      taskId: "TASK-001",
      agentId: "claude-code",
      evidence: {
        git_commit: { commitSha: "abc1234", subject: "feat: finish task 1" },
        test_output: { command: "pnpm test", exitCode: 0, summary: "5 passed" },
      },
    });
    expect(completed.task.status).toBe("done");
    expect(completed.unlockedTaskIds).toEqual(["TASK-002"]);

    const t2After = await repo.getTask(ws.id, "TASK-002");
    expect(t2After?.status).toBe("ready");

    // Verify updateTaskResolvedModel persists in DB
    await repo.updateTaskResolvedModel(ws.id, "TASK-002", "anthropic/claude-sonnet-4");
    const t2Updated = await repo.getTask(ws.id, "TASK-002");
    expect(t2Updated?.resolvedModel).toBe("anthropic/claude-sonnet-4");

    // Verify deleteNodeByRelPath cleans up task_dependencies
    await repo.deleteNodeByRelPath(ws.id, "tasks/TASK-002.md");
    const depsAfterDelete = await repo.getTaskDependencies(ws.id, "TASK-002");
    expect(depsAfterDelete).toEqual([]);

    await repo.close();
  });

  it("serializes 4 concurrent OS processes claiming 2 ready tasks without double-claims", async () => {
    const dir = await makeTempDir("hm-mp-");
    const dbPath = path.join(dir, ".hivemark", "hivemark.db");
    const repo = new SqliteHivemarkRepository(dbPath);
    const ws = await repo.ensureWorkspace({
      slug: "concurrent",
      name: "Concurrent",
      vaultPath: dir,
    });

    for (const num of ["001", "002"]) {
      const node = await repo.upsertNode({
        workspaceId: ws.id,
        slug: `task-${num}`,
        relPath: `tasks/TASK-${num}.md`,
        nodeType: "task",
        title: `Task ${num}`,
        contentHash: num,
        frontmatter: {},
        wordCount: 5,
        mtimeMs: 1,
      });
      await repo.createTask({
        workspaceId: ws.id,
        id: `TASK-${num}`,
        nodeId: node.id,
        title: `Task ${num}`,
        complexity: "low",
      });
    }
    await repo.close();

    const workerPath = path.join(
      path.dirname(fileURLToPath(import.meta.url)),
      "claim-worker.mjs"
    );

    const results = await Promise.all([
      runWorker(workerPath, dbPath, ws.id, "antigravity"),
      runWorker(workerPath, dbPath, ws.id, "claude-code"),
      runWorker(workerPath, dbPath, ws.id, "cursor-grok"),
      runWorker(workerPath, dbPath, ws.id, "zcode"),
    ]);

    const claimedIds = results
      .map((r) => r.claimedId)
      .filter((id): id is string => id !== null);

    expect(claimedIds).toHaveLength(2);
    expect(new Set(claimedIds)).toEqual(new Set(["TASK-001", "TASK-002"]));
  });
});
