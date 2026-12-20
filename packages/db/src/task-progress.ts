import {
  ReportProgressToolSchema,
  RemoteCommitVerificationSchema,
  TaskProgressSchema,
  type ReportProgressInput,
  type TaskCheckpoint,
  type TaskGitActivity,
  type RemoteCommitVerification,
} from "@hivemark/core";
import type { AgentLogRecord, HivemarkRepository, TaskRecord } from "./repository.js";

const PROGRESS_ACTION = "task.progress";
const REMOTE_CHECK_ACTION = "task.remote_commit_verified";
export async function recordRemoteCommitVerification(repo: HivemarkRepository, workspaceId: string, taskId: string, checkpointId: string, result: RemoteCommitVerification, actor: string) {
  const payload = { checkpointId, result: RemoteCommitVerificationSchema.parse(result) };
  const log = await repo.appendLog({ workspaceId, taskId: taskId.toUpperCase(), agentId: actor, action: REMOTE_CHECK_ACTION, payload });
  return { ...payload.result, checkedAt: log.createdAt.toISOString(), checkedBy: log.agentId };
}

async function attachRemoteChecks(repo: HivemarkRepository, workspaceId: string, taskId: string, checkpoints: TaskCheckpoint[]): Promise<TaskCheckpoint[]> {
  if (!checkpoints.length) return checkpoints;
  const checks = await repo.listLogs(workspaceId, { taskId, action: REMOTE_CHECK_ACTION, limit: 200 });
  const latest = new Map<string, TaskCheckpoint["remoteVerification"]>();
  for (const log of checks) {
    const checkpointId = log.payload.checkpointId;
    const parsed = RemoteCommitVerificationSchema.safeParse(log.payload.result);
    if (typeof checkpointId === "string" && parsed.success && !latest.has(checkpointId)) latest.set(checkpointId, { ...parsed.data, checkedAt: log.createdAt.toISOString(), checkedBy: log.agentId });
  }
  return checkpoints.map((checkpoint) => {
    const remoteVerification = latest.get(checkpoint.id);
    return remoteVerification ? { ...checkpoint, remoteVerification } : checkpoint;
  });
}

function checkpointFromLog(log: AgentLogRecord): TaskCheckpoint {
  return {
    ...TaskProgressSchema.parse(log.payload),
    id: log.id,
    agentId: log.agentId,
    createdAt: log.createdAt.toISOString(),
  };
}

export async function recordTaskProgress(
  repo: HivemarkRepository,
  workspaceId: string,
  defaultAgentId: string,
  input: ReportProgressInput
): Promise<TaskCheckpoint> {
  const { task_id, agent_id, claimed_at, ...progress } = ReportProgressToolSchema.parse(input);
  const log = await repo.appendLog({
    workspaceId,
    taskId: task_id.toUpperCase(),
    agentId: agent_id ?? defaultAgentId,
    action: PROGRESS_ACTION,
    leaseClaimedAt: new Date(claimed_at),
    payload: progress,
  });
  return checkpointFromLog(log);
}

export async function listTaskCheckpoints(
  repo: HivemarkRepository,
  workspaceId: string,
  taskId: string,
  limit = 20
): Promise<TaskCheckpoint[]> {
  const logs = await repo.listLogs(workspaceId, { taskId, action: PROGRESS_ACTION, limit });
  return attachRemoteChecks(repo, workspaceId, taskId, logs.map(checkpointFromLog));
}

export async function findTaskCheckpoint(
  repo: HivemarkRepository,
  workspaceId: string,
  taskId: string,
  checkpointId?: string
): Promise<TaskCheckpoint | null> {
  const [log] = await repo.listLogs(workspaceId, {
    taskId,
    action: PROGRESS_ACTION,
    id: checkpointId,
    limit: 1,
  });
  return log ? (await attachRemoteChecks(repo, workspaceId, taskId, [checkpointFromLog(log)]))[0] ?? null : null;
}

export async function getResumeCheckpoint(
  repo: HivemarkRepository,
  workspaceId: string,
  taskId: string,
  checkpointId?: string
): Promise<TaskCheckpoint> {
  const checkpoint = await findTaskCheckpoint(repo, workspaceId, taskId, checkpointId);
  if (!checkpoint) throw new Error(`No matching checkpoint for task ${taskId.toUpperCase()}.`);
  return checkpoint;
}

export function reportedTaskGit(checkpoints: TaskCheckpoint[]): TaskGitActivity | undefined {
  const snapshots = checkpoints.filter((checkpoint) => checkpoint.git);
  const latest = snapshots[0]?.git;
  if (!latest) return undefined;
  const commits = new Map<string, { sha: string; subject: string }>();
  for (const snapshot of snapshots) {
    const sha = snapshot.git?.commit_sha;
    if (sha && !commits.has(sha)) commits.set(sha, { sha, subject: snapshot.summary });
  }
  return {
    source: "reported",
    branch: latest.branch,
    baseSha: latest.base_sha,
    headSha: latest.commit_sha,
    dirty: latest.dirty,
    files: latest.changed_files ?? [],
    commits: [...commits.values()],
  };
}


export async function withTaskRecovery(
  repo: HivemarkRepository,
  workspaceId: string,
  tasks: TaskRecord[]
) {
  const checkpoints = new Map<string, string>();
  const leaseActions = new Map<string, string>();
  const candidates = tasks.filter((task) => ["ready", "claimed", "in_progress"].includes(task.status));
  // D1 limits the number of bound parameters per statement.
  for (let offset = 0; offset < candidates.length; offset += 80) {
    const batch = candidates.slice(offset, offset + 80);
    const [progress, leases] = await Promise.all([
      repo.listLatestTaskLogs(workspaceId, batch.map((task) => task.id), [PROGRESS_ACTION]),
      repo.listLatestTaskLogs(
        workspaceId,
        batch.filter((task) => task.status === "ready").map((task) => task.id),
        ["task.claimed", "task.handed_off", "task.completed", "task.unlocked", "lock.expired", "lock.released"]
      ),
    ]);
    for (const log of progress) {
      if (log.taskId && TaskProgressSchema.safeParse(log.payload).success) checkpoints.set(log.taskId, log.id);
    }
    for (const log of leases) {
      if (log.taskId) leaseActions.set(log.taskId, log.action);
    }
  }

  return tasks.map((task) => ({
    ...task,
    recovery: {
      checkpointId: checkpoints.get(task.id) ?? null,
      leaseExpired: leaseActions.get(task.id) === "lock.expired",
    },
  }));
}
