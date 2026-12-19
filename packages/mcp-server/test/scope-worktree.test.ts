import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { HivemarkService } from "../src/index.js";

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
