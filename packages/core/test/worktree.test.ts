import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  TaskWorktreeError,
  ensureTaskWorktree,
  removeTaskWorktree,
  taskWorktreeBranch,
} from "../src/index.js";

const tempDirs: string[] = [];

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

async function makeRepo(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "hivemd-wt-"));
  tempDirs.push(dir);
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.email", "test@example.com");
  git(dir, "config", "user.name", "Test");
  await writeFile(path.join(dir, "README.md"), "hello\n");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "init");
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

describe("task worktrees", () => {
  it("creates an isolated worktree on a task branch and reuses it", async () => {
    const repo = await makeRepo();
    const first = await ensureTaskWorktree({ repoRoot: repo, taskId: "task-007" });
    expect(first.created).toBe(true);
    expect(first.branch).toBe("hivemd/task-007");
    expect(first.path).toBe(path.join(repo, ".hivemd", "worktrees", "TASK-007"));
    expect(existsSync(path.join(first.path, "README.md"))).toBe(true);
    expect(git(first.path, "rev-parse", "--abbrev-ref", "HEAD")).toBe("hivemd/task-007");
    // Main checkout stays clean.
    expect(git(repo, "status", "--porcelain")).toBe("");

    const again = await ensureTaskWorktree({ repoRoot: repo, taskId: "TASK-007" });
    expect(again.created).toBe(false);
    expect(again.path).toBe(first.path);
  });

  it("keeps a dirty worktree and removes a clean one, keeping the branch", async () => {
    const repo = await makeRepo();
    const wt = await ensureTaskWorktree({ repoRoot: repo, taskId: "TASK-001" });
    await writeFile(path.join(wt.path, "change.txt"), "wip\n");

    const refused = await removeTaskWorktree({ repoRoot: repo, taskId: "TASK-001" });
    expect(refused.removed).toBe(false);
    expect(existsSync(wt.path)).toBe(true);

    git(wt.path, "add", ".");
    git(wt.path, "commit", "-q", "-m", "work");
    const removed = await removeTaskWorktree({ repoRoot: repo, taskId: "TASK-001" });
    expect(removed.removed).toBe(true);
    expect(existsSync(wt.path)).toBe(false);
    expect(git(repo, "branch", "--list", taskWorktreeBranch("TASK-001"))).toContain(
      "hivemd/task-001"
    );

    // Re-claiming the task reattaches the existing branch with its commits.
    const back = await ensureTaskWorktree({ repoRoot: repo, taskId: "TASK-001" });
    expect(existsSync(path.join(back.path, "change.txt"))).toBe(true);
  });

  it("rejects unsafe task ids and non-repositories", async () => {
    const repo = await makeRepo();
    await expect(
      ensureTaskWorktree({ repoRoot: repo, taskId: "../evil" })
    ).rejects.toBeInstanceOf(TaskWorktreeError);
    const plain = await mkdtemp(path.join(os.tmpdir(), "hivemd-nogit-"));
    tempDirs.push(plain);
    await expect(
      ensureTaskWorktree({ repoRoot: plain, taskId: "TASK-1" })
    ).rejects.toBeInstanceOf(TaskWorktreeError);
  });
});
