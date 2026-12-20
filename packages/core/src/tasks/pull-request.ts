import { z } from "zod";

const githubPullRequestUrl = /^https:\/\/github\.com\/([a-z\d][a-z\d-]{0,38})\/((?!\.{1,2}\/)[a-z\d_.-]{1,100})\/pull\/([1-9]\d{0,9})\/?$/i;

export const PullRequestUrlSchema = z.string().trim().regex(githubPullRequestUrl, "Use a GitHub pull request URL, such as https://github.com/owner/repo/pull/123");
export const LinkTaskPullRequestSchema = z.object({
  task_id: z.string().trim().min(1).max(64),
  agent_id: z.string().trim().min(1).max(120).optional(),
  claimed_at: z.string().datetime().describe("Use task.claimedAt from the active claim."),
  url: PullRequestUrlSchema,
  move_to_review: z.boolean().optional().describe("Defaults to true for an open PR. Set false to attach a reference without releasing the lease."),
  notes: z.string().trim().max(600).optional().describe("Optional notes for the Review handoff."),
});

export type LinkTaskPullRequestInput = z.infer<typeof LinkTaskPullRequestSchema>;

export function parsePullRequestUrl(input: string) {
  const [, owner, repo, number] = githubPullRequestUrl.exec(PullRequestUrlSchema.parse(input))!;
  const repository = `${owner}/${repo}`.toLowerCase();
  return { repository, number: Number(number), url: `https://github.com/${repository}/pull/${number}` };
}

export const TaskPullRequestSnapshotSchema = z.object({
  status: z.enum(["draft", "open", "closed", "merged"]),
  ci: z.enum(["failed", "pending", "passed", "none", "unknown"]).optional(),
  review: z.enum(["needed", "changes_requested", "approval_recorded", "unknown"]).optional(),
  checkedAt: z.string().datetime(),
  headSha: z.string().regex(/^[a-f0-9]{40}$/i).optional(),
  mergeSha: z.string().regex(/^[a-f0-9]{40}$/i).optional(),
});

export type TaskPullRequestSnapshot = z.infer<typeof TaskPullRequestSnapshotSchema>;

export interface TaskPullRequest {
  id: string;
  url: string;
  agentId: string;
  createdAt: string;
  snapshot?: TaskPullRequestSnapshot;
}

export interface TaskActivityEvent {
  id: string;
  action: string;
  agentId: string;
  createdAt: string;
  pullRequest?: { url: string; snapshot: TaskPullRequestSnapshot; previous?: TaskPullRequestSnapshot };
  githubEvent?: { event: string; action?: string; repository: string; details: { status?: string; conclusion?: string; review?: string; headSha?: string; mergeSha?: string } };
}

export type TaskPullRequestStatus = "draft" | "open" | "closed" | "merged";

export interface TaskPullRequestReview {
  status: TaskPullRequestStatus | "unavailable";
  ci?: "failed" | "pending" | "passed" | "none" | "unknown";
  review?: "needed" | "changes_requested" | "approval_recorded" | "unknown";
  checkedAt?: string;
  headSha?: string;
  mergeSha?: string;
  stale?: boolean;
}

export const ReviewTaskIdsSchema = z.string().transform((value) => [...new Set(value.toUpperCase().split(","))])
  .pipe(z.array(z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/i)).min(1).max(8));

export interface GitHubAccess {
  repository?: string;
  token?: string;
}

interface GitHubFile {
  path: string;
  status: string;
}

export interface TaskPullRequestDetails {
  title: string;
  status: TaskPullRequestStatus;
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
  requested_reviewers: z.array(z.unknown()).optional(),
  requested_teams: z.array(z.unknown()).optional(),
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

function githubPullRequest(url: string, options: GitHubAccess) {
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

  return { read, pullPath: `/pulls/${reference.number}` };
}

function pullStatus(info: z.infer<typeof pull>): TaskPullRequestStatus {
  if (info.merged) return "merged";
  return info.state === "open" && info.draft ? "draft" : info.state;
}

export async function fetchTaskPullRequestStatus(url: string, options: GitHubAccess = {}) {
  const { read, pullPath } = githubPullRequest(url, options);
  return pullStatus(await read(pullPath, pull));
}

const reviews = z.array(z.object({
  user: z.object({ login: z.string() }).nullable(),
  state: z.string(),
  commit_id: sha.nullable().optional(),
}));

export async function fetchTaskPullRequestReview(url: string, options: GitHubAccess = {}): Promise<TaskPullRequestReview> {
  const { read, pullPath } = githubPullRequest(url, options);
  const info = await read(pullPath, pull);
  const status = pullStatus(info);
  const commitInfo = { headSha: info.head.sha, ...(info.merged && info.merge_commit_sha ? { mergeSha: info.merge_commit_sha } : {}) };

  const headPath = `/commits/${info.head.sha}`;
  const [checkRuns, commitStatuses, prReviews] = await Promise.allSettled([
    read(`${headPath}/check-runs?per_page=50&filter=latest`, runs),
    read(`${headPath}/status?per_page=50`, statuses),
    status === "open" ? read(`${pullPath}/reviews?per_page=100`, reviews) : undefined,
  ]);
  const runData = checkRuns.status === "fulfilled" ? checkRuns.value : undefined;
  const statusData = commitStatuses.status === "fulfilled" ? commitStatuses.value : undefined;
  const ciResults = [
    ...(runData?.check_runs.map(({ status, conclusion }) => conclusion ?? status) ?? []),
    ...(statusData?.statuses.map(({ state }) => state) ?? []),
  ];
  const incomplete = !runData || !statusData ||
    runData.total_count > runData.check_runs.length || statusData.total_count > statusData.statuses.length;
  const failure = new Set(["failure", "error", "timed_out", "cancelled", "action_required", "startup_failure", "stale"]);
  const settled = new Set(["success", "neutral", "skipped"]);
  let ci: TaskPullRequestReview["ci"];
  if (ciResults.some((result) => failure.has(result))) ci = "failed";
  else if (ciResults.some((result) => !settled.has(result))) ci = "pending";
  else if (incomplete) ci = "unknown";
  else ci = ciResults.length ? "passed" : "none";

  if (status !== "open") return { status, ci, ...commitInfo };
  const reviewData = prReviews.status === "fulfilled" ? prReviews.value : undefined;
  if (!reviewData || reviewData.length >= 100) return { status, ci, review: "unknown", ...commitInfo };
  const opinions = new Map<string, z.infer<typeof reviews>[number]>();
  for (const review of reviewData) {
    if (!review.user) continue;
    if (review.state === "DISMISSED") opinions.delete(review.user.login);
    else if (["APPROVED", "CHANGES_REQUESTED"].includes(review.state)) opinions.set(review.user.login, review);
  }
  const latest = [...opinions.values()];
  if (latest.some((review) => review.state === "CHANGES_REQUESTED")) return { status, ci, review: "changes_requested", ...commitInfo };
  const requested = Boolean(info.requested_reviewers?.length || info.requested_teams?.length);
  const approved = latest.some((review) => review.state === "APPROVED" && review.commit_id === info.head.sha);
  return { status, ci, review: !requested && approved ? "approval_recorded" : "needed", ...commitInfo };
}

export async function fetchTaskPullRequest(
  url: string,
  options: GitHubAccess = {}
): Promise<TaskPullRequestDetails> {
  const { read, pullPath } = githubPullRequest(url, options);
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
    status: pullStatus(info),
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
