import { findScopeOverlaps, parseTaskScope } from "@hivemd/core";
import type {
  ClaimNextTaskInput,
  ClaimScopeSnapshot,
  HivemdRepository,
  TaskRecord,
} from "./repository.js";

export interface ScopeConflict {
  taskId: string;
  blockedBy: string;
  blockedByAssignee: string | null;
  overlaps: Array<[string, string]>;
}

export interface ScopedClaimResult {
  task: TaskRecord | null;
  /** Scope of the claimed task (empty when unscoped or nothing claimed). */
  scope: string[];
  /** Ready tasks that were skipped because an active task holds their paths. */
  conflicts: ScopeConflict[];
}

const MAX_CLAIM_ATTEMPTS = 5;

function isActive(task: TaskRecord, nowMs: number): boolean {
  if (task.status !== "claimed" && task.status !== "in_progress") return false;
  return !task.leaseExpiresAt || task.leaseExpiresAt.getTime() > nowMs;
}

function scopeOf(task: TaskRecord, scopes: Map<string, string[]>): string[] {
  return scopes.get(task.nodeId) ?? [];
}

function conflictsFor(
  task: TaskRecord,
  scope: string[],
  holders: TaskRecord[],
  scopes: Map<string, string[]>
): ScopeConflict | null {
  if (scope.length === 0) return null;
  for (const holder of holders) {
    if (holder.id === task.id) continue;
    const overlaps = findScopeOverlaps(scope, scopeOf(holder, scopes));
    if (overlaps.length > 0) {
      return {
        taskId: task.id,
        blockedBy: holder.id,
        blockedByAssignee: holder.assignee,
        overlaps,
      };
    }
  }
  return null;
}

/** SQLite and D1 share the same JSON representation for the scope snapshot. */
export const sqliteScopeSnapshotCondition = `
  EXISTS (
    SELECT 1 FROM (SELECT json(?) AS snapshot) AS guard
    JOIN nodes AS candidate_node ON candidate_node.id = t.node_id
    WHERE guard.snapshot -> '$.blocked' -> t.id IS NULL
      AND guard.snapshot -> '$.tasks' ->> t.id = t.node_id
      AND guard.snapshot -> '$.nodes' -> candidate_node.id ->> 'type' = candidate_node.node_type
      AND guard.snapshot -> '$.nodes' -> candidate_node.id -> 'scope'
          = COALESCE(candidate_node.frontmatter_json -> 'scope', 'null')
      AND NOT EXISTS (
        SELECT 1 FROM tasks AS holder
        JOIN nodes AS holder_node ON holder_node.id = holder.node_id
        WHERE holder.workspace_id = t.workspace_id
          AND holder.status IN ('claimed', 'in_progress')
          AND (holder.lease_expires_at IS NULL OR holder.lease_expires_at > ?)
          AND (
            (guard.snapshot -> '$.active' ->> holder.id) IS NOT holder.node_id
            OR (guard.snapshot -> '$.nodes' -> holder_node.id ->> 'type') IS NOT holder_node.node_type
            OR (guard.snapshot -> '$.nodes' -> holder_node.id -> 'scope')
               IS NOT COALESCE(holder_node.frontmatter_json -> 'scope', 'null')
          )
      )
  )
`;

/**
 * Evaluate path patterns in JS, then let the repository claim only if every
 * current holder and the selected candidate still match the evaluated scopes.
 * A competing claim can invalidate the snapshot without publishing a claim
 * that would need to be rolled back.
 */
export async function claimNextTaskWithScopeGuard(
  repo: HivemdRepository,
  { excludeTaskIds, ...input }: ClaimNextTaskInput
): Promise<ScopedClaimResult> {
  // Carried in the snapshot: D1 limits the number of bound parameters.
  const excluded = new Set(excludeTaskIds?.map((id) => id.toUpperCase()));
  let previousSnapshot: string | undefined;
  let conflicts: ScopeConflict[] = [];

  for (let attempt = 0; attempt < MAX_CLAIM_ATTEMPTS; attempt += 1) {
    const nowMs = Date.now();
    const [tasks, workspaceNodes] = await Promise.all([
      repo.listTasks(input.workspaceId),
      repo.listNodes(input.workspaceId),
    ]);
    const taskNodeIds = new Set(tasks.map((task) => task.nodeId));
    const nodes = workspaceNodes.filter((node) => taskNodeIds.has(node.id));
    const holders = tasks.filter((task) => isActive(task, nowMs));
    const scopes = new Map(
      nodes.filter((node) => node.nodeType === "task").map((node) => [
        node.id,
        parseTaskScope(node.frontmatter),
      ])
    );
    conflicts = [];
    const blocked: Array<[string, true]> = [];
    for (const task of tasks) {
      if (excluded.has(task.id)) {
        blocked.push([task.id, true]);
        continue;
      }
      const conflict = conflictsFor(task, scopeOf(task, scopes), holders, scopes);
      if (!conflict) continue;
      blocked.push([task.id, true]);
      if (task.status === "ready") conflicts.push(conflict);
    }

    const scopeSnapshot: ClaimScopeSnapshot = {
      nodes: Object.fromEntries(nodes.map((node) => [
        node.id,
        { type: node.nodeType, scope: node.frontmatter.scope ?? null },
      ])),
      tasks: Object.fromEntries(tasks.map((task) => [task.id, task.nodeId])),
      active: Object.fromEntries(holders.map((task) => [task.id, task.nodeId])),
      blocked: Object.fromEntries(blocked),
    };

    const fingerprint = JSON.stringify(scopeSnapshot);
    if (fingerprint === previousSnapshot) break;
    previousSnapshot = fingerprint;

    const task = await repo.claimNextTask({ ...input, scopeSnapshot });
    if (task) return { task, scope: scopeOf(task, scopes), conflicts };
  }

  return { task: null, scope: [], conflicts };
}

/** Human-readable reason for a claim that was blocked by path scopes. */
export function describeScopeConflicts(conflicts: ScopeConflict[]): string {
  return conflicts
    .map(
      (c) =>
        `${c.taskId} blocked by ${c.blockedBy}${
          c.blockedByAssignee ? ` (${c.blockedByAssignee})` : ""
        } on ${c.overlaps.map(([a, b]) => (a === b ? a : `${a} ~ ${b}`)).join(", ")}`
    )
    .join("; ");
}
