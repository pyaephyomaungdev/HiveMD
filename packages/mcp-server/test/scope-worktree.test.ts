import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HivemarkService, createHivemarkMcpServer } from "../src/index.js";

const tempDirs: string[] = [];

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "Agent",
      GIT_AUTHOR_EMAIL: "agent@hivemd.test",
      GIT_COMMITTER_NAME: "Agent",
      GIT_COMMITTER_EMAIL: "agent@hivemd.test",
    },
  }).trim();
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

async function setup(initialCommit = true) {
  const repo = await mkdtemp(path.join(os.tmpdir(), "hm-scope-repo-"));
  tempDirs.push(repo);
  git(repo, "init", "-q", "-b", "main");
  if (initialCommit) {
    await writeFile(path.join(repo, "README.md"), "hi\n");
    git(repo, "add", ".");
    git(repo, "commit", "-q", "-m", "init");
  }
  const vault = path.join(repo, ".hivemd", "vault");
  await mkdir(path.join(vault, "tasks"), { recursive: true });
  const service = new HivemarkService({
    vaultPath: vault,
    repoRoot: repo,
    defaultAgentId: "tester",
    skipRemoteModelSync: true,
  });
  await service.initialize();
  return { repo, vault, service };
}

describe("path-scope locks + task worktrees", () => {
  it("resumes the original checkout after a lease expires and preserves its checkpoint and committed diff", async () => {
    const { service, repo: repoPath } = await setup();
    git(repoPath, "remote", "add", "origin", "https://github.com/example/project.git");
    const client = new Client({ name: "checkpoint-test", version: "1.0.0" });
    const server = createHivemarkMcpServer(service);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    const call = async (name: string, args: Record<string, unknown>) => {
      const result = await client.callTool({ name, arguments: args });
      const [content] = result.content as Array<{ text: string }>;
      return { error: result.isError, data: JSON.parse(content!.text) };
    };
    try {
      const { task } = await service.createTask({ title: "Document feature", objective: "Edit README.md", scope: ["README.md"] });
      const first = await call("claim_next_task", { task_id: task.id, agent_id: "agent-a", worktree: true });
      expect(first.data).toMatchObject({ claimed: true, task: { id: task.id } });
      const checkout: string = first.data.worktree.path;
      await writeFile(path.join(checkout, "README.md"), "Documented feature\n");
      git(checkout, "add", "README.md");
      git(checkout, "commit", "-q", "-m", "docs: document feature");
      const head = git(checkout, "rev-parse", "HEAD");

      const report = {
        task_id: task.id,
        claimed_at: first.data.task.claimedAt,
        agent_id: "agent-a",
        stage: "testing",
        summary: "Saved documentation draft",
        next_step: "Review the uncommitted detail",
        context: { decisions: ["Keep the current vault format"], references: ["README.md"], blocker: "Test needs a rerun" },
        tests: [{ command: "pnpm test", exit_code: 1, summary: "One test to rerun", ran_at: "2026-12-19T12:00:00.000Z" }],
      };
      const wrongOwner = await call("report_progress", { ...report, agent_id: "agent-b" });
      expect(wrongOwner.error).toBe(true);
      const publishedBranch = "hivemd/shared-docs";
      const staleReport = await call("report_progress", {
        ...report,
        git: { commit_sha: "a".repeat(40), published_branch: publishedBranch },
      });
      expect(staleReport.data.checkpoint.git).toMatchObject({ commit_sha: head, dirty: false });
      expect(staleReport.data.checkpoint.git).not.toHaveProperty("published_branch");

      const portableReport = await call("report_progress", {
        ...report,
        git: { commit_sha: head, published_branch: publishedBranch },
      });
      expect(portableReport.data.checkpoint.git).toMatchObject({
        commit_sha: head, dirty: false, published_branch: publishedBranch,
      });
      const remoteFetch = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json({ commit: { sha: head } }));
      try {
        const verified = await call("verify_remote_commit", { task_id: task.id, checkpoint_id: portableReport.data.checkpoint.id });
        expect(verified.data).toMatchObject({ status: "verified", commitSha: head, checkedAt: expect.any(String), checkedBy: "tester" });
        const reread = await call("get_task", { task_id: task.id });
        expect(reread.data.checkpoints.find((item: { id: string }) => item.id === portableReport.data.checkpoint.id)).toMatchObject({ remoteVerification: verified.data });
      } finally { remoteFetch.mockRestore(); }

      // A second checkout can fetch exactly the commit recorded in the handoff.
      const remote = await mkdtemp(path.join(os.tmpdir(), "hm-handoff-remote-"));
      const second = await mkdtemp(path.join(os.tmpdir(), "hm-handoff-next-"));
      tempDirs.push(remote, second);
      git(remote, "init", "--bare", "-q");
      git(checkout, "push", "-q", remote, `HEAD:refs/heads/${publishedBranch}`);
      git(second, "init", "-q");
      git(second, "fetch", "-q", remote, `refs/heads/${publishedBranch}`);
      git(second, "checkout", "-q", "--detach", "FETCH_HEAD");
      expect(git(second, "rev-parse", "HEAD")).toBe(portableReport.data.checkpoint.git.commit_sha);
      expect(await readFile(path.join(second, "README.md"), "utf8")).toBe("Documented feature\n");

      await writeFile(path.join(checkout, "README.md"), "Documented feature\nUncommitted detail\n");
      const saved = await call("report_progress", report);
      expect(saved.error).toBeFalsy();
      expect(saved.data.checkpoint).toMatchObject({ next_step: report.next_step, tests: [{ ran_at: "2026-12-19T12:00:00.000Z" }], git: { commit_sha: head, dirty: true, observed_at: expect.any(String) } });

      const pr = { ...report, url: "https://github.com/example/repo/pull/17", move_to_review: false };
      expect((await call("link_task_pull_request", { ...pr, agent_id: "agent-b" })).error).toBe(true);
      const linked = await call("link_task_pull_request", pr);
      expect(linked.data.pullRequest).toMatchObject({ url: pr.url, agentId: "agent-a" });
      const requested = await call("get_task", { task_id: task.id });
      expect(requested.data.pullRequests).toEqual([linked.data.pullRequest]);

      const repo = service.getRepository();
      await repo.reapExpiredLocks(service.getWorkspace().id, new Date(Date.now() + 31 * 60_000));
      expect(await service.listBoardTasks()).toMatchObject([{
        id: task.id,
        status: "ready",
        recovery: { checkpointId: saved.data.checkpoint.id, leaseExpired: true },
      }]);
      expect((await call("report_progress", report)).error).toBe(true);
      expect((await call("link_task_pull_request", pr)).error).toBe(true);
      const resumeArgs = { task_id: task.id, checkpoint_id: saved.data.checkpoint.id, agent_id: "agent-b" };
      const unconfirmed = await call("resume_task", resumeArgs);
      expect(unconfirmed.data).toMatchObject({ claimed: false });
      const resumed = await call("resume_task", { ...resumeArgs, previous_agent_stopped: true });
      expect(resumed.data).toMatchObject({
        claimed: true,
        task: { assignee: "agent-b" },
        worktree: { path: checkout, created: false },
        checkpoint: { id: saved.data.checkpoint.id, context: report.context },
      });
      expect(await service.listBoardTasks()).toMatchObject([{
        id: task.id,
        status: "claimed",
        recovery: { checkpointId: saved.data.checkpoint.id, leaseExpired: false },
      }]);
      expect(await readFile(path.join(checkout, "README.md"), "utf8")).toContain("Uncommitted detail");

      const current = await service.getTask(task.id);
      const activity = await service.getTaskActivity(current.task, true);
      expect(activity.checkpoints).toHaveLength(3);
      expect(activity.events.map((event) => event.action)).toContain("task.pull_request_linked");
      expect(activity.git).toMatchObject({ dirty: true, files: ["README.md"], commits: [{ sha: head }] });
      expect(activity.diff?.patch).toContain("+Documented feature");
      expect(activity.diff?.patch).not.toContain("Uncommitted detail");
    } finally {
      await client.close();
      await server.close();
      await service.close();
    }
  });

  it("lets parallel agents work on disjoint scopes in separate worktrees", async () => {
    const { repo, vault, service } = await setup();
    try {
      const web = await service.createTask({
        title: "Web change",
        objective: "Edit the web app",
        complexity: "low",
        scope: ["./apps/web/**"],
      });
      const webToo = await service.createTask({
        title: "Another web change",
        objective: "Edit App.tsx",
        complexity: "low",
        scope: ["apps/web/src/App.tsx"],
      });
      const db = await service.createTask({
        title: "DB change",
        objective: "Edit db",
        complexity: "low",
        scope: ["packages/db"],
      });

      const md = await readFile(path.join(vault, web.relPath), "utf8");
      expect(md).toContain("apps/web/**");

      const a = await service.claimNextTask({
        agentId: "agent-a",
        currentModel: "auto",
        worktree: true,
      });
      expect(a.task?.id).toBe(web.task.id);
      expect(a.scope).toEqual(["apps/web/**"]);
      expect(a.worktree?.branch).toBe(`hivemd/${web.task.id.toLowerCase()}`);
      expect(existsSync(path.join(a.worktree!.path, "README.md"))).toBe(true);

      const b = await service.claimNextTask({
        agentId: "agent-b",
        currentModel: "auto",
        worktree: true,
      });
      expect(b.task?.id).toBe(db.task.id);
      expect(b.scopeConflicts?.map((c) => c.taskId)).toEqual([webToo.task.id]);
      expect(b.worktree?.path).not.toBe(a.worktree?.path);

      const c = await service.claimNextTask({ agentId: "agent-c", currentModel: "auto" });
      expect(c.claimed).toBe(false);
      expect(c.reason).toContain(`blocked by ${web.task.id}`);

      // Scope survives the frontmatter rewrite done on claim.
      expect((await service.getTask(web.task.id)).scope).toEqual(["apps/web/**"]);

      // Agent A commits inside its worktree and completes; checkout is cleaned up.
      await mkdir(path.join(a.worktree!.path, "apps", "web"), { recursive: true });
      await writeFile(path.join(a.worktree!.path, "apps", "web", "x.ts"), "export {};\n");
      // One file outside the declared scope: completion warns but still succeeds.
      await writeFile(path.join(a.worktree!.path, "NOTES.md"), "stray\n");
      git(a.worktree!.path, "add", ".");
      git(a.worktree!.path, "commit", "-q", "-m", "web change");
      const sha = git(a.worktree!.path, "rev-parse", "HEAD");

      const done = await service.completeTask({
        taskId: web.task.id,
        agentId: "agent-a",
        evidence: {
          git_commit: { commitSha: sha },
          test_output: { command: "pnpm test", exitCode: 0, summary: "1 passed (1)", passedCount: 1 },
        },
      });
      expect(done.task.status).toBe("done");
      expect(done.outOfScopeFiles).toEqual(["NOTES.md"]);
      const doneMd = await readFile(path.join(vault, web.relPath), "utf8");
      expect(doneMd).toContain("outside the task scope");
      expect(done.worktree?.removed).toBe(true);
      expect(existsSync(a.worktree!.path)).toBe(false);
      expect(git(repo, "branch", "--list", a.worktree!.branch)).toContain(a.worktree!.branch);
      expect(git(repo, "status", "--porcelain")).not.toContain("worktrees");

      // The web path is free again.
      const d = await service.claimNextTask({ agentId: "agent-c", currentModel: "auto" });
      expect(d.task?.id).toBe(webToo.task.id);
      expect(d.worktree).toBeUndefined();
    } finally {
      await service.close();
    }
  });

  it("rejects scopes that escape the repository", async () => {
    const { service } = await setup();
    try {
      await expect(
        service.createTask({ title: "bad", objective: "bad", scope: ["../outside"] })
      ).rejects.toThrow(/inside the repository/);
    } finally {
      await service.close();
    }
  });

  it("leaves the task ready when a requested worktree cannot be created", async () => {
    const { vault, service } = await setup(false);
    try {
      const { task, relPath } = await service.createTask({
        title: "Worktree test",
        objective: "Edit the web app",
        complexity: "low",
        scope: ["apps/web"],
      });
      const original = await readFile(path.join(vault, relPath), "utf8");
      const failed = await service.claimNextTask({
        agentId: "agent-a",
        currentModel: "auto",
        taskId: task.id,
        worktree: true,
      });
      expect(failed).toMatchObject({ claimed: false, worktreeError: expect.any(String) });
      expect(failed.reason).toContain(task.id);
      expect((await service.getTask(task.id)).task).toMatchObject({
        status: "ready",
        assignee: null,
        leaseExpiresAt: null,
        resolvedModel: task.resolvedModel,
      });
      expect(await readFile(path.join(vault, relPath), "utf8")).toBe(original);

      const retry = await service.claimNextTask({
        agentId: "agent-b",
        currentModel: "auto",
        taskId: task.id,
        worktree: false,
      });
      expect(retry).toMatchObject({ claimed: true, task: { id: task.id, assignee: "agent-b" } });
    } finally {
      await service.close();
    }
  });
});
