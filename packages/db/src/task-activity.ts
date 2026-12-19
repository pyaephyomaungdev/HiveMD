import {
  LinkTaskPullRequestSchema,
  parsePullRequestUrl,
  PullRequestUrlSchema,
  type LinkTaskPullRequestInput,
  type TaskActivityEvent,
  type TaskPullRequest,
} from "@hivemark/core";
import { sanitizeLogPayload } from "./sanitize.js";
import type { AgentLogRecord, HivemarkRepository } from "./repository.js";

const PR_ACTION = "task.pull_request_linked";

function toActivity({ id, action, agentId, createdAt }: AgentLogRecord): TaskActivityEvent {
  return { id, action, agentId, createdAt: createdAt.toISOString() };
}

function toPullRequest(log: AgentLogRecord): TaskPullRequest | null {
  const url = PullRequestUrlSchema.safeParse(log.payload.url);
  if (!url.success) return null;
  const { id, agentId, createdAt } = toActivity(log);
  return { id, agentId, createdAt, url: url.data };
}

export async function linkTaskPullRequest(
  repo: HivemarkRepository,
  workspaceId: string,
  defaultAgentId: string,
  input: LinkTaskPullRequestInput
) {
  const { task_id, agent_id, claimed_at, url } = LinkTaskPullRequestSchema.parse(input);
  const reference = parsePullRequestUrl(url);
  const payload = sanitizeLogPayload({ url: reference.url });
  if (payload.url !== reference.url) throw new Error("The pull request URL contains a credential-like value.");
  const log = await repo.appendLog({
    workspaceId,
    taskId: task_id.toUpperCase(),
    agentId: agent_id ?? defaultAgentId,
    action: PR_ACTION,
    leaseClaimedAt: new Date(claimed_at),
    payload,
  });
  const { id, agentId, createdAt } = toActivity(log);
  return { id, agentId, createdAt, url: reference.url };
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
  const logs = await repo.listLogs(workspaceId, { taskId, limit: 50 });
  return logs.map(toActivity);
}
