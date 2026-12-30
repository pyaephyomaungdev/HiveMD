import { execFile } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/** Worktrees live under `<repo>/.hivemd/worktrees/<TASK-ID>`. */
export const TASK_WORKTREE_DIR = path.join(".hivemd", "worktrees");

const TASK_ID_REGEX = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

export class TaskWorktreeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TaskWorktreeError";
  }
}

export interface TaskWorktreeInfo {
  taskId: string;
  path: string;
  branch: string;
  /** false when an existing worktree for this task was reused. */
  created: boolean;
}

function assertTaskId(taskId: string): string {
  const id = taskId.trim().toUpperCase();
  if (!TASK_ID_REGEX.test(id)) {
    throw new TaskWorktreeError(`Invalid task id for worktree: "${taskId}"`);
  }
  return id;
}

export function taskWorktreeBranch(taskId: string): string {
  return `hivemd/${assertTaskId(taskId).toLowerCase()}`;
}

export function taskWorktreePath(repoRoot: string, taskId: string): string {
  return path.join(path.resolve(repoRoot), TASK_WORKTREE_DIR, assertTaskId(taskId));
}

async function git(repoRoot: string, args: string[]): Promise<string> {
  try {
    const res = await execFileAsync("git", args, {
      cwd: repoRoot,
      timeout: 30_000,
      maxBuffer: 4 * 1024 * 1024,
    });
    return res.stdout.trim();
  } catch (error) {
    const stderr =
      (error as { stderr?: string }).stderr?.trim() ||
      (error instanceof Error ? error.message : String(error));
    throw new TaskWorktreeError(`git ${args[0]} failed: ${stderr}`);
  }
}

async function branchExists(repoRoot: string, branch: string): Promise<boolean> {
  try {
    await git(repoRoot, ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`]);
    return true;
  } catch {
    return false;
  }
}

/**
 * Finds the task's existing worktree. It is normally under `repoRoot`, but
 * earlier versions could create it under a linked worktree instead.
 * Only paths HiveMD creates and Git lists for this repository are returned.
 */
export async function findTaskWorktree(repoRoot: string, taskId: string): Promise<string | undefined> {
  const expected = taskWorktreePath(repoRoot, taskId);
  const out = await git(repoRoot, ["worktree", "list", "--porcelain"]);
  const canonical = (p: string): string => {
    try {
      return realpathSync(p);
    } catch {
      return path.resolve(p);
    }
  };
  const registered = out
    .split(/\r?\n/)
    .filter((line) => line.startsWith("worktree "))
    .map((line) => path.normalize(line.slice("worktree ".length)))
    .filter((candidate) => existsSync(candidate));
  const target = canonical(expected);
  if (registered.some((candidate) => canonical(candidate) === target)) return expected;
  const suffix = path.sep + path.join(TASK_WORKTREE_DIR, assertTaskId(taskId));
  return registered.find((candidate) => candidate.endsWith(suffix));
}

/**
 * Creates (or reuses) an isolated git worktree for a task on branch
 * `hivemd/<task-id>`, branched from `baseRef` (default: current HEAD).
 */
export async function ensureTaskWorktree(input: {
  repoRoot: string;
  taskId: string;
  baseRef?: string;
}): Promise<TaskWorktreeInfo> {
  const repoRoot = path.resolve(input.repoRoot);
  const taskId = assertTaskId(input.taskId);
  const branch = taskWorktreeBranch(taskId);
  const wtPath = taskWorktreePath(repoRoot, taskId);

  await git(repoRoot, ["rev-parse", "--is-inside-work-tree"]).catch(() => {
    throw new TaskWorktreeError(`Not a git repository: ${repoRoot}`);
  });

  const existing = await findTaskWorktree(repoRoot, taskId);
  if (existing) return { taskId, path: existing, branch, created: false };

  const container = path.join(repoRoot, TASK_WORKTREE_DIR);
  await mkdir(container, { recursive: true });
  // Keep task worktrees out of the main checkout's `git status`.
  const ignoreFile = path.join(container, ".gitignore");
  if (!existsSync(ignoreFile)) {
    await writeFile(ignoreFile, "*\n", "utf8");
  }

  // Clean up stale registrations whose directory was deleted by hand.
  await git(repoRoot, ["worktree", "prune"]);

  const args = (await branchExists(repoRoot, branch))
    ? ["worktree", "add", wtPath, branch]
    : ["worktree", "add", "-b", branch, wtPath, input.baseRef?.trim() || "HEAD"];
  if (args[args.length - 1]?.startsWith("-")) {
    throw new TaskWorktreeError(`Invalid base ref: "${input.baseRef}"`);
  }
  await git(repoRoot, args);
  return { taskId, path: wtPath, branch, created: true };
}

export interface RemoveTaskWorktreeResult {
  removed: boolean;
  path: string;
  branch: string;
  reason?: string;
}

/**
 * Removes a task worktree. The branch is kept so its commits can be merged.
 * Refuses (without throwing) when the worktree has uncommitted changes.
 */
export async function removeTaskWorktree(input: {
  repoRoot: string;
  taskId: string;
}): Promise<RemoveTaskWorktreeResult> {
  const repoRoot = path.resolve(input.repoRoot);
  const wtPath =
    (await findTaskWorktree(repoRoot, input.taskId).catch(() => undefined)) ??
    taskWorktreePath(repoRoot, input.taskId);
  const branch = taskWorktreeBranch(input.taskId);

  if (!existsSync(wtPath)) {
    return { removed: false, path: wtPath, branch, reason: "no worktree" };
  }
  try {
    const dirty = await git(wtPath, ["status", "--porcelain"]);
    if (dirty) {
      return {
        removed: false,
        path: wtPath,
        branch,
        reason: "worktree has uncommitted changes; left in place",
      };
    }
    await git(repoRoot, ["worktree", "remove", wtPath]);
    return { removed: true, path: wtPath, branch };
  } catch (error) {
    return {
      removed: false,
      path: wtPath,
      branch,
      reason: error instanceof Error ? error.message : String(error),
    };
  }
}
