import type { TaskItem } from "./types";

export function getTaskRecoveryState(task: TaskItem, now = Date.now()) {
  const active = task.status === "claimed" || task.status === "in_progress";
  const liveLeaseExpired = active && task.leaseExpiresAt !== null && Date.parse(task.leaseExpiresAt) <= now;
  return {
    active,
    leaseExpired: liveLeaseExpired || (task.status === "ready" && task.recovery?.leaseExpired === true),
    claimable: task.status === "ready" || liveLeaseExpired,
  };
}
