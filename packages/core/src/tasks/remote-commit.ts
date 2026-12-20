import { z } from "zod";
import type { TaskCheckpoint } from "./progress.js";

export const RemoteCommitVerificationSchema = z.object({
  status: z.enum(["verified", "branch_missing", "access_required", "commit_not_on_branch", "repository_unconfigured", "checkpoint_incomplete", "unavailable"]),
  repository: z.string().optional(), branch: z.string().optional(), commitSha: z.string().optional(), headSha: z.string().optional(),
});

export interface RemoteCommitVerification {
  status: "verified" | "branch_missing" | "access_required" | "commit_not_on_branch"
    | "repository_unconfigured" | "checkpoint_incomplete" | "unavailable";
  repository?: string;
  branch?: string;
  commitSha?: string;
  headSha?: string;
}

/** A GitHub repository name, never a URL or a caller-supplied API host. */
export function githubRepositoryName(value: string | undefined): string | undefined {
  const name = value?.trim().toLowerCase();
  return name && /^[a-z\d][a-z\d-]{0,38}\/(?!\.{1,2}$)[a-z\d_.-]{1,100}$/i.test(name) ? name : undefined;
}

const sha = z.string().regex(/^[a-f0-9]{40}$/i);
const branchHead = z.object({ commit: z.object({ sha }) });
const comparison = z.object({ status: z.enum(["ahead", "behind", "diverged", "identical"]) });

export async function verifyGitHubCheckpoint(
  git: TaskCheckpoint["git"],
  access: { repository?: string; token?: string }
): Promise<RemoteCommitVerification> {
  const branch = git?.published_branch;
  const commitSha = git?.commit_sha?.toLowerCase();
  if (!branch || !commitSha || !sha.safeParse(commitSha).success ||
    branch.split("/").some((part) => !part || part.startsWith(".") || part.endsWith(".lock")) ||
    branch.endsWith(".") || branch === "@" || branch.includes("..") || branch.includes("@{") ||
    /[\0-\x20\x7f~^:?*[\\]/.test(branch)) {
    return { status: "checkpoint_incomplete" };
  }
  const repository = githubRepositoryName(access.repository);
  if (!repository) return { status: "repository_unconfigured", branch, commitSha };
  const context = { repository, branch, commitSha };

  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "HiveMD",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (access.token) headers.Authorization = `Bearer ${access.token}`;
  const signal = AbortSignal.timeout(5_000);
  const read = (path: string) => fetch(`https://api.github.com/repos/${repository}${path}`, {
    headers, redirect: "error", signal,
  });
  const unavailableStatus = (response: Response) => {
    if (response.status === 429 || response.headers.get("x-ratelimit-remaining") === "0" ||
      response.headers.has("retry-after")) return "unavailable";
    return [401, 403, 404].includes(response.status) ? "access_required" : "unavailable";
  };

  try {
    const ref = await read(`/branches/${encodeURIComponent(branch)}`);
    if (ref.status === 404) {
      // GitHub also returns 404 for inaccessible repositories. The branch list
      // requires the same Contents permission as the individual branch.
      const list = await read("/branches?per_page=1");
      return { ...context, status: list.ok ? "branch_missing" : unavailableStatus(list) };
    }
    if (!ref.ok) return { ...context, status: unavailableStatus(ref) };

    const headSha = branchHead.parse(await ref.json()).commit.sha.toLowerCase();
    if (headSha === commitSha) return { ...context, headSha, status: "verified" };

    // Compare immutable SHAs so a concurrent push does not change the result.
    const result = await read(`/compare/${commitSha}...${headSha}?per_page=1`);
    if (result.status === 404) {
      const branches = await read("/branches?per_page=1");
      return { ...context, headSha, status: branches.ok ? "commit_not_on_branch" : unavailableStatus(branches) };
    }
    if (!result.ok) return { ...context, headSha, status: unavailableStatus(result) };
    const { status } = comparison.parse(await result.json());
    return { ...context, headSha, status: status === "ahead" || status === "identical"
      ? "verified" : "commit_not_on_branch" };
  } catch {
    return { ...context, status: "unavailable" };
  }
}
