import type { TaskStatus } from "../types.js";

export const ALLOWED_TASK_TRANSITIONS: Record<TaskStatus, readonly TaskStatus[]> = {
  backlog: ["ready"],
  ready: ["claimed", "backlog"],
  claimed: ["in_progress", "ready", "review", "done"],
  in_progress: ["review", "done", "ready"],
  review: ["done", "ready", "in_progress"],
  done: [],
};

export class InvalidTransitionError extends Error {
  constructor(from: TaskStatus, to: TaskStatus) {
    super(`Invalid task status transition: "${from}" -> "${to}"`);
    this.name = "InvalidTransitionError";
  }
}

export class CircularDependencyError extends Error {
  readonly cycle: string[];

  constructor(cycle: string[]) {
    super(`Circular dependency detected: ${cycle.join(" -> ")}`);
    this.name = "CircularDependencyError";
    this.cycle = cycle;
  }
}

export function assertValidTaskTransition(from: TaskStatus, to: TaskStatus): void {
  if (from === to) return;
  const allowed = ALLOWED_TASK_TRANSITIONS[from];
  if (!allowed.includes(to)) {
    throw new InvalidTransitionError(from, to);
  }
}

/**
 * Checks whether adding `taskId -> newDependsOn` introduces a cycle.
 * Returns the cycle path if found, or `null` if acyclic.
 */
export function detectDependencyCycle(
  taskId: string,
  newDependsOn: string[],
  existingEdges: ReadonlyMap<string, readonly string[]>
): string[] | null {
  const normalizedTask = taskId.toUpperCase();
  const normalizedDeps = newDependsOn.map((d) => d.toUpperCase());

  if (normalizedDeps.includes(normalizedTask)) {
    return [normalizedTask, normalizedTask];
  }

  const visited = new Set<string>();
  const stack: string[] = [];

  const dfs = (current: string): string[] | null => {
    if (current === normalizedTask) {
      return [normalizedTask, ...stack];
    }
    if (visited.has(current)) return null;
    visited.add(current);

    const neighbors = existingEdges.get(current) ?? [];
    for (const nextRaw of neighbors) {
      const next = nextRaw.toUpperCase();
      stack.push(next);
      const found = dfs(next);
      if (found) return found;
      stack.pop();
    }
    return null;
  };

  for (const dep of normalizedDeps) {
    stack.push(dep);
    const cycle = dfs(dep);
    if (cycle) return cycle;
    stack.pop();
  }

  return null;
}

export function shouldPromoteBacklogTask(
  status: TaskStatus,
  dependencyStatuses: readonly TaskStatus[]
): boolean {
  if (status !== "backlog") return false;
  return dependencyStatuses.every((s) => s === "done");
}
