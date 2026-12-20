import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { githubRepositoryName, taskWorktreeBranch, taskWorktreePath, type TaskGitActivity, type TaskGitDiff } from "@hivemark/core";

const run = promisify(execFile);
const SHA = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i;
const MAX_COMMITS = 20;
const MAX_FILES = 40;
const MAX_DIFF = 48 * 1024;

async function git(cwd: string, argv: string[]): Promise<string> {
  const result = await run("git", argv, { cwd, timeout: 4_000, maxBuffer: 256 * 1024 });
  return result.stdout;
}

async function optionalGit(cwd: string, argv: string[], raw = false): Promise<string | undefined> {
  try {
    const output = await git(cwd, argv);
    return raw ? output : output.trim() || undefined;
  } catch {
    return undefined;
  }
}

export async function readOriginGitHubRepository(repoRoot: string): Promise<string | undefined> {
  const remote = await optionalGit(repoRoot, ["config", "--get", "remote.origin.url"]);
  if (!remote) return undefined;
  const ssh = /^(?:git@github\.com:|ssh:\/\/git@github\.com\/)([^?#]+)$/i.exec(remote);
  if (ssh?.[1]) return githubRepositoryName(ssh[1].replace(/\/$/, "").replace(/\.git$/i, ""));
  try {
    const url = new URL(remote);
    if (url.protocol !== "https:" || url.host !== "github.com") return undefined;
    return githubRepositoryName(url.pathname.slice(1).replace(/\/$/, "").replace(/\.git$/i, ""));
  } catch {
    return undefined;
  }
}

export async function readGitCommit(repoRoot: string, sha: string): Promise<string | undefined> {
  if (!SHA.test(sha)) return undefined;
  return optionalGit(repoRoot, ["rev-parse", "--verify", `${sha}^{commit}`]);
}

export async function isGitAncestor(repoRoot: string, ancestor: string, head: string): Promise<boolean> {
  if (!SHA.test(ancestor) || !SHA.test(head)) return false;
  try {
    await git(repoRoot, ["merge-base", "--is-ancestor", ancestor, head]);
    return true;
  } catch {
    return false;
  }
}

export async function inspectTaskBranch(repoRoot: string, taskId: string) {
  if (!/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(taskId)) return undefined;
  const branch = taskWorktreeBranch(taskId);
  const ref = `refs/heads/${branch}`;
  const headSha = await optionalGit(repoRoot, ["rev-parse", "--verify", `${ref}^{commit}`]);
  if (!headSha) return undefined;

  const worktreePath = taskWorktreePath(repoRoot, taskId);
  const symbolicRef = await optionalGit(worktreePath, ["symbolic-ref", "--quiet", "HEAD"]);
  let worktree: string | undefined;
  if (symbolicRef === ref) {
    const [repoGitDir, worktreeGitDir] = await Promise.all([
      optionalGit(repoRoot, ["rev-parse", "--path-format=absolute", "--git-common-dir"]),
      optionalGit(worktreePath, ["rev-parse", "--path-format=absolute", "--git-common-dir"]),
    ]);
    if (repoGitDir && repoGitDir === worktreeGitDir) worktree = worktreePath;
  }

  return { branch, headSha, worktree };
}

export async function readTaskGitActivity(input: {
  repoRoot: string;
  taskId: string;
  baseSha?: string;
  evidenceSha?: string;
  includeDiff?: boolean;
}): Promise<{ git: TaskGitActivity; diff?: TaskGitDiff } | undefined> {
  const { repoRoot, taskId, baseSha, evidenceSha, includeDiff } = input;
  const checkout = await inspectTaskBranch(repoRoot, taskId);
  const head = checkout?.headSha ?? (evidenceSha && await readGitCommit(repoRoot, evidenceSha));
  if (!head) return undefined;

  const base = checkout
    ? (baseSha && await isGitAncestor(repoRoot, baseSha, head)
      ? baseSha
      : await optionalGit(repoRoot, ["merge-base", "HEAD", head]))
    : undefined;
  const revision = base ? `${base}..${head}` : head;
  const [log, names, status] = await Promise.all([
    optionalGit(repoRoot, ["log", checkout && base ? `-${MAX_COMMITS + 1}` : "-1", "--format=%H%x00%aI%x00%s", revision, "--"]),
    optionalGit(repoRoot, base
      ? ["diff", "--no-ext-diff", "--no-textconv", "--name-only", "-z", base, head, "--"]
      : ["diff-tree", "--root", "--no-commit-id", "-r", "--name-only", "-z", head, "--"], true),
    checkout?.worktree
      ? optionalGit(checkout.worktree, ["status", "--porcelain=v1", "--no-renames", "-z"], true)
      : undefined,
  ]);
  const commits = (log?.split("\n") ?? []).slice(0, MAX_COMMITS).map((line) => {
    const [sha, authoredAt, subject] = line.split("\0");
    return { sha: sha!, authoredAt, subject: subject ?? "" };
  });
  const files = (names?.split("\0") ?? []).filter(Boolean);
  const dirtyFiles = (status?.split("\0") ?? []).filter(Boolean).map((line) => line.slice(3));
  const combined = [...new Set([...files, ...dirtyFiles])];
  const activity: TaskGitActivity = {
    source: "local",
    branch: checkout?.branch,
    baseSha: base,
    headSha: head,
    dirty: status === undefined ? undefined : status.length > 0,
    files: combined.slice(0, MAX_FILES),
    commits,
    truncated: combined.length > MAX_FILES || (log?.split("\n").length ?? 0) > MAX_COMMITS,
  };

  if (!includeDiff) return { git: activity };
  const args = base
    ? ["diff", "--no-ext-diff", "--no-textconv", "--no-color", base, head, "--"]
    : ["show", "--format=", "--no-ext-diff", "--no-textconv", "--no-color", head, "--"];
  let patch: string | null = null;
  let truncated = false;
  try {
    patch = await git(repoRoot, args);
  } catch (error) {
    const failure = error as { code?: string; stdout?: string };
    if (failure.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" && typeof failure.stdout === "string") {
      patch = failure.stdout;
      truncated = true;
    }
  }
  truncated ||= (patch?.length ?? 0) > MAX_DIFF;
  return { git: activity, diff: { patch: patch?.slice(0, MAX_DIFF) ?? null, truncated } };
}
