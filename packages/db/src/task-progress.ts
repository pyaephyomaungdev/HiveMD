import {
  ReportProgressToolSchema,
  TaskProgressSchema,
  type ReportProgressInput,
  type TaskCheckpoint,
  type TaskGitActivity,
} from "@hivemark/core";
import type { AgentLogRecord, HivemarkRepository } from "./repository.js";

const PROGRESS_ACTION = "task.progress";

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
  return logs.map(checkpointFromLog);
}

export async function getResumeCheckpoint(
  repo: HivemarkRepository,
  workspaceId: string,
  taskId: string,
  checkpointId?: string
): Promise<TaskCheckpoint> {
  const [log] = await repo.listLogs(workspaceId, {
    taskId,
    action: PROGRESS_ACTION,
    id: checkpointId,
    limit: 1,
  });
  if (!log) throw new Error(`No matching checkpoint for task ${taskId.toUpperCase()}.`);
  return checkpointFromLog(log);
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
