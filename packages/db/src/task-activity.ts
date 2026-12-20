import {
  LinkTaskPullRequestSchema,
  TaskPullRequestSnapshotSchema,
  fetchTaskPullRequestReview,
  fetchTaskPullRequestStatus,
  type GitHubAccess,
  type TaskPullRequestReview,
  parsePullRequestUrl,
  PullRequestUrlSchema,
  type LinkTaskPullRequestInput,
  type TaskActivityEvent,
  type TaskPullRequest,
} from "@hivemark/core";
import { sanitizeLogPayload } from "./sanitize.js";
import { assertCurrentTaskLease, type AgentLogRecord, type HivemarkRepository, type TaskRecord } from "./repository.js";

const PR_ACTION = "task.pull_request_linked";

function toActivity({ id, action, agentId, createdAt }: AgentLogRecord): TaskActivityEvent {
  return { id, action, agentId, createdAt: createdAt.toISOString() };
}

function toPullRequest(log: AgentLogRecord): TaskPullRequest | null {
  const url = PullRequestUrlSchema.safeParse(log.payload.url);
  if (!url.success) return null;
  const { id, agentId, createdAt } = toActivity(log);
  const snapshot = TaskPullRequestSnapshotSchema.safeParse(log.payload.snapshot);
  return { id, agentId, createdAt, url: url.data, ...(snapshot.success && { snapshot: snapshot.data }) };
}

export async function linkTaskPullRequest(
  repo: HivemarkRepository,
  workspaceId: string,
  defaultAgentId: string,
  input: LinkTaskPullRequestInput,
  github: GitHubAccess,
  handoff: (input: { taskId: string; agentId: string; notes: string; targetStatus: "review"; leaseClaimedAt: Date }) => Promise<{ task: TaskRecord }>
) {
  const { task_id, agent_id, claimed_at, url, move_to_review = true, notes } = LinkTaskPullRequestSchema.parse(input);
  const reference = parsePullRequestUrl(url);
  const payload = sanitizeLogPayload({ url: reference.url });
  if (payload.url !== reference.url) throw new Error("The pull request URL contains a credential-like value.");
  const taskId = task_id.toUpperCase();
  const agentId = agent_id ?? defaultAgentId;
  const leaseClaimedAt = new Date(claimed_at);
  if (move_to_review) {
    const task = await repo.getTask(workspaceId, taskId);
    if (!task) throw new Error(`Task not found: ${taskId}`);
    assertCurrentTaskLease(task, agentId, leaseClaimedAt, Date.now());
    const status = await fetchTaskPullRequestStatus(reference.url, github);
    if (status !== "open" && status !== "draft") {
      throw new Error("Only open pull requests enter Review. Set move_to_review=false to attach a closed PR as a reference.");
    }
  }

  const log = await repo.appendLog({
    workspaceId,
    taskId,
    agentId,
    action: PR_ACTION,
    leaseClaimedAt,
    payload,
  });
  const { id, createdAt } = toActivity(log);
  const pullRequest = { id, agentId, createdAt, url: reference.url };
  if (!move_to_review) return { pullRequest, movedToReview: false };
  try {
    const { task } = await handoff({
      taskId, agentId, notes: notes || `Submitted for review in ${reference.url}`,
      targetStatus: "review", leaseClaimedAt,
    });
    return { pullRequest, movedToReview: true, task };
  } catch (error) {
    const task = await repo.getTask(workspaceId, taskId);
    if (task?.status === "review") return { pullRequest, movedToReview: true, task };
    return {
      pullRequest, movedToReview: false, task,
      reviewError: error instanceof Error ? error.message : "The task could not move to Review.",
    };
  }
}

export async function listTaskPullRequests(repo: HivemarkRepository, workspaceId: string, taskId: string) {
  const logs = await repo.listLogs(workspaceId, { taskId, action: PR_ACTION, limit: 100 });
  const links = new Map<string, TaskPullRequest>();
  for (const log of logs) {
    const link = toPullRequest(log);
    if (link && !links.has(link.url)) links.set(link.url, link);
  }
  return [...links.values()];
}

export async function findTaskPullRequest(repo: HivemarkRepository, workspaceId: string, taskId: string, id: string) {
  const [task, [log]] = await Promise.all([
    repo.getTask(workspaceId, taskId),
    repo.listLogs(workspaceId, { taskId, action: PR_ACTION, id, limit: 1 }),
  ]);
  if (!task) return null;
  return log ? toPullRequest(log) : null;
}

export async function listTaskActivityEvents(repo: HivemarkRepository, workspaceId: string, taskId: string) {
  const [logs, pullRequestLogs] = await Promise.all([
    repo.listLogs(workspaceId, { taskId, limit: 50 }),
    repo.listLogs(workspaceId, { taskId, action: PR_ACTION, limit: 100 }),
  ]);
  const events: TaskActivityEvent[] = logs.map((log) => {
    const activity = toActivity(log);
    if (log.action !== "task.github_webhook") return activity;
    const { event, action, repository, details } = log.payload;
    if (typeof event !== "string" || typeof repository !== "string" || !details || typeof details !== "object" || Array.isArray(details)) return activity;
    return { ...activity, githubEvent: { event, ...(typeof action === "string" ? { action } : {}), repository, details } };
  });
  for (const log of pullRequestLogs) {
    const url = PullRequestUrlSchema.safeParse(log.payload.url);
    if (!url.success || !Array.isArray(log.payload.history)) continue;
    let previous: TaskPullRequest["snapshot"];
    for (const [index, entry] of log.payload.history.entries()) {
      const parsed = TaskPullRequestSnapshotSchema.safeParse(entry);
      if (!parsed.success) continue;
      const snapshot = parsed.data;
      events.push({
        id: `${log.id}:pr:${index}`,
        action: "task.pull_request_status_changed",
        agentId: log.agentId,
        createdAt: snapshot.checkedAt,
        pullRequest: { url: url.data, snapshot, ...(previous && { previous }) },
      });
      previous = snapshot;
    }
  }
  return events.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}


const retryAfter = new Map<string, number>();

async function refreshPullRequestSnapshot(
  repo: HivemarkRepository, workspaceId: string, link: TaskPullRequest, github: GitHubAccess, force = false
): Promise<TaskPullRequestReview> {
  const snapshot = link.snapshot;
  const started = Date.now();
  const ttl = force ? 15_000 : snapshot?.status === "merged" ? 3_600_000 : 180_000;
  if (snapshot && started - Date.parse(snapshot.checkedAt) < ttl) return snapshot;

  const key = JSON.stringify([workspaceId, link.id]);
  const fallback: TaskPullRequestReview = snapshot ? { ...snapshot, stale: true } : { status: "unavailable" };
  if ((retryAfter.get(key) ?? 0) > started) return fallback;

  let result: TaskPullRequestReview;
  try {
    result = await fetchTaskPullRequestReview(link.url, github);
  } catch {
    if (retryAfter.size >= 500) retryAfter.delete(retryAfter.keys().next().value!);
    retryAfter.set(key, started + 60_000);
    return fallback;
  }
  // Timestamp the start so a slower request cannot replace a newer observation.
  const updated = TaskPullRequestSnapshotSchema.parse({ ...result, checkedAt: new Date(started).toISOString() });
  await repo.savePullRequestSnapshot(workspaceId, link.id, updated);
  return updated;
}

export async function getTaskPullRequestSnapshot(
  repo: HivemarkRepository, workspaceId: string, taskId: string, linkId: string, github: GitHubAccess, force = false
) {
  const link = await findTaskPullRequest(repo, workspaceId, taskId, linkId);
  return link ? refreshPullRequestSnapshot(repo, workspaceId, link, github, force) : null;
}

export async function listTaskReviews(
  repo: HivemarkRepository, workspaceId: string, taskIds: string[], github: GitHubAccess
) {
  const reviews: Record<string, TaskPullRequestReview & { url: string }> = {};
  for (let offset = 0; offset < taskIds.length; offset += 3) {
    await Promise.all(taskIds.slice(offset, offset + 3).map(async (taskId) => {
      const task = await repo.getTask(workspaceId, taskId);
      if (task?.status !== "review") return;
      const [log] = await repo.listLogs(workspaceId, { taskId, action: PR_ACTION, limit: 1 });
      const link = log && toPullRequest(log);
      if (!link) return;
      const result = await refreshPullRequestSnapshot(repo, workspaceId, link, github);
      reviews[taskId] = { url: link.url, ...result };
    }));
  }
  return reviews;
}
