import { z } from "zod";

const githubPullRequestUrl = /^https:\/\/github\.com\/([a-z\d][a-z\d-]{0,38})\/((?!\.{1,2}\/)[a-z\d_.-]{1,100})\/pull\/([1-9]\d{0,9})\/?$/i;

export const PullRequestUrlSchema = z.string().trim().regex(githubPullRequestUrl, "Use a GitHub pull request URL, such as https://github.com/owner/repo/pull/123");
export const LinkTaskPullRequestSchema = z.object({
  task_id: z.string().trim().min(1).max(64),
  agent_id: z.string().trim().min(1).max(120).optional(),
  claimed_at: z.string().datetime().describe("Use task.claimedAt from the active claim."),
  url: PullRequestUrlSchema,
});

export type LinkTaskPullRequestInput = z.infer<typeof LinkTaskPullRequestSchema>;

export function parsePullRequestUrl(input: string) {
  const [, owner, repo, number] = githubPullRequestUrl.exec(PullRequestUrlSchema.parse(input))!;
  const repository = `${owner}/${repo}`.toLowerCase();
  return { repository, number: Number(number), url: `https://github.com/${repository}/pull/${number}` };
}

export interface TaskPullRequest {
  id: string;
  url: string;
  agentId: string;
  createdAt: string;
}

export interface TaskActivityEvent {
  id: string;
  action: string;
  agentId: string;
  createdAt: string;
}

interface GitHubFile {
  path: string;
  status: string;
}

export interface TaskPullRequestDetails {
  title: string;
  status: "draft" | "open" | "closed" | "merged";
  base: string;
  headSha: string;
  mergeSha?: string;
  mergedAt?: string;
  checks: Array<{ name: string; result: string }>;
  checksIncomplete: boolean;
  files: GitHubFile[];
  filesIncomplete: boolean;
  mergeFiles?: GitHubFile[];
  mergeFilesIncomplete: boolean;
}

const sha = z.string().regex(/^[a-f0-9]{40}$/i);
const pull = z.object({
  title: z.string(),
  state: z.enum(["open", "closed"]),
  draft: z.boolean().optional(),
  merged: z.boolean(),
  merged_at: z.string().nullable(),
  merge_commit_sha: sha.nullable(),
  changed_files: z.number(),
  base: z.object({ ref: z.string() }),
  head: z.object({ sha }),
});
const files = z.array(z.object({ filename: z.string(), status: z.string() }));
const commit = z.object({ files: files.optional() });
const runs = z.object({
  total_count: z.number(),
  check_runs: z.array(z.object({ name: z.string(), status: z.string(), conclusion: z.string().nullable() })),
});
const statuses = z.object({
  total_count: z.number(),
  statuses: z.array(z.object({ context: z.string(), state: z.string() })),
});

export async function fetchTaskPullRequest(
  url: string,
  options: { repository?: string; token?: string } = {}
): Promise<TaskPullRequestDetails> {
  const reference = parsePullRequestUrl(url);
  const base = `https://api.github.com/repos/${reference.repository}`;
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "HiveMD",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (options.token && options.repository?.trim().toLowerCase() === reference.repository) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  const read = async <T>(path: string, schema: z.ZodType<T>) => {
    const response = await fetch(base + path, { headers, redirect: "error", signal: AbortSignal.timeout(5_000) });
    if (!response.ok) throw new Error("GitHub could not return the pull request. Check repository access or retry later.");
    const parsed = schema.safeParse(await response.json());
    if (!parsed.success) throw new Error("GitHub returned an unexpected response.");
    return parsed.data;
  };

  const pullPath = `/pulls/${reference.number}`;
  const info = await read(pullPath, pull);
  const mergeSha = info.merged ? info.merge_commit_sha ?? undefined : undefined;
  const headPath = `/commits/${info.head.sha}`;
  const [checkRuns, commitStatuses, prFiles, mergeCommit] = await Promise.allSettled([
    read(`${headPath}/check-runs?per_page=50&filter=latest`, runs),
    read(`${headPath}/status?per_page=50`, statuses),
    read(`${pullPath}/files?per_page=50`, files),
    mergeSha ? read(`/commits/${mergeSha}?per_page=50`, commit) : undefined,
  ]);
  const runData = checkRuns.status === "fulfilled" ? checkRuns.value : undefined;
  const statusData = commitStatuses.status === "fulfilled" ? commitStatuses.value : undefined;
  const prFileData = prFiles.status === "fulfilled" ? prFiles.value : undefined;
  const mergeFileData = mergeCommit.status === "fulfilled" ? mergeCommit.value?.files : undefined;
  const toFiles = (entries: z.infer<typeof files>) => entries.map(({ filename, status }) => ({ path: filename, status }));
  return {
    title: info.title,
    status: info.merged ? "merged" : info.state === "open" && info.draft ? "draft" : info.state,
    base: info.base.ref,
    headSha: info.head.sha,
    mergeSha,
    mergedAt: info.merged_at ?? undefined,
    checks: [
      ...(runData?.check_runs.map(({ name, status, conclusion }) => ({ name, result: conclusion ?? status })) ?? []),
      ...(statusData?.statuses.map(({ context, state }) => ({ name: context, result: state })) ?? []),
    ],
    checksIncomplete: !runData || !statusData ||
      runData.total_count > runData.check_runs.length || statusData.total_count > statusData.statuses.length,
    files: toFiles(prFileData ?? []),
    filesIncomplete: !prFileData || info.changed_files > prFileData.length,
    mergeFiles: mergeFileData ? toFiles(mergeFileData) : undefined,
    mergeFilesIncomplete: Boolean(mergeSha && (!mergeFileData || mergeFileData.length >= 50)),
  };
}
