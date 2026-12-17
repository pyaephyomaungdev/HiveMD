import { findScopeOverlaps, parseTaskScope } from "@hivemark/core";
import type {
  ClaimNextTaskInput,
  HivemarkRepository,
  NodeRecord,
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

/** Deterministic "who claimed first" order, so racing agents agree on a winner. */
function claimedBefore(a: TaskRecord, b: TaskRecord): boolean {
  const am = a.claimedAt?.getTime() ?? 0;
  const bm = b.claimedAt?.getTime() ?? 0;
  return am !== bm ? am < bm : a.id < b.id;
}

async function loadScopes(
  repo: HivemarkRepository,
  workspaceId: string
): Promise<Map<string, string[]>> {
  const nodes: NodeRecord[] = await repo.listNodes(workspaceId);
  const byNode = new Map<string, string[]>();
  for (const node of nodes) {
    if (node.nodeType !== "task") continue;
    const scope = parseTaskScope(node.frontmatter);
    if (scope.length > 0) byNode.set(node.id, scope);
  }
  return byNode;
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

/**
 * Claims the next ready task while honouring task path scopes ("path locks"):
 * a ready task whose `scope` overlaps the scope of a claimed/in_progress task
 * is skipped.
 *
 * Works on every repository dialect without schema changes. The pre-check is
 * not atomic with the claim, so after claiming we re-check: if another agent
 * concurrently claimed an overlapping task *earlier*, we release ours and try
 * the next candidate. Both agents use the same ordering, so exactly one wins.
 */
export async function claimNextTaskWithScopeGuard(
  repo: HivemarkRepository,
  input: ClaimNextTaskInput
): Promise<ScopedClaimResult> {
  const excluded = new Set((input.excludeTaskIds ?? []).map((id) => id.toUpperCase()));
  const conflicts = new Map<string, ScopeConflict>();

  for (let attempt = 0; attempt < MAX_CLAIM_ATTEMPTS; attempt += 1) {
    const nowMs = Date.now();
    const tasks = await repo.listTasks(input.workspaceId);
    let scopes = new Map<string, string[]>();
    const active = tasks.filter((t) => isActive(t, nowMs));
    if (active.length > 0) {
      scopes = await loadScopes(repo, input.workspaceId);
      const scopedHolders = active.filter((t) => scopeOf(t, scopes).length > 0);
      if (scopedHolders.length > 0) {
        for (const t of tasks) {
          if (t.status !== "ready") continue;
          const conflict = conflictsFor(t, scopeOf(t, scopes), scopedHolders, scopes);
          if (conflict) {
            excluded.add(t.id.toUpperCase());
            conflicts.set(t.id, conflict);
          }
        }
      }
    }

    if (input.taskId && excluded.has(input.taskId.toUpperCase())) {
      return { task: null, scope: [], conflicts: [...conflicts.values()] };
    }

    const claimed = await repo.claimNextTask({
      ...input,
      excludeTaskIds: [...excluded],
    });
    if (!claimed) {
      return { task: null, scope: [], conflicts: [...conflicts.values()] };
    }

    if (active.length === 0) {
      scopes = await loadScopes(repo, input.workspaceId);
    }
    const claimedScope = scopeOf(claimed, scopes);
    if (claimedScope.length === 0) {
      return { task: claimed, scope: [], conflicts: [...conflicts.values()] };
    }

    // Post-claim check against tasks claimed concurrently by other agents.
    const after = await repo.listTasks(input.workspaceId);
    const afterNow = Date.now();
    const rivals = after.filter(
      (t) => t.id !== claimed.id && isActive(t, afterNow) && claimedBefore(t, claimed)
    );
    if (rivals.some((r) => !scopes.has(r.nodeId))) {
      scopes = await loadScopes(repo, input.workspaceId);
    }
    const lost = conflictsFor(claimed, claimedScope, rivals, scopes);
    if (!lost) {
      return { task: claimed, scope: claimedScope, conflicts: [...conflicts.values()] };
    }

    await repo.releaseLock(input.workspaceId, claimed.id, input.agentId);
    await repo.appendLog({
      workspaceId: input.workspaceId,
      taskId: claimed.id,
      agentId: input.agentId,
      action: "task.scope_conflict",
      payload: { blockedBy: lost.blockedBy, overlaps: lost.overlaps },
    });
    excluded.add(claimed.id.toUpperCase());
    conflicts.set(claimed.id, lost);
    if (input.taskId) {
      return { task: null, scope: [], conflicts: [...conflicts.values()] };
    }
  }

  return { task: null, scope: [], conflicts: [...conflicts.values()] };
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
