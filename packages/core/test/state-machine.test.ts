import { describe, expect, it } from "vitest";
import {
  InvalidTransitionError,
  assertValidTaskTransition,
  detectDependencyCycle,
  shouldPromoteBacklogTask,
} from "../src/index.js";

describe("state-machine", () => {
  it("allows valid status transitions and rejects invalid ones", () => {
    expect(() => assertValidTaskTransition("backlog", "ready")).not.toThrow();
    expect(() => assertValidTaskTransition("ready", "claimed")).not.toThrow();
    expect(() => assertValidTaskTransition("claimed", "done")).not.toThrow();

    expect(() => assertValidTaskTransition("done", "ready")).toThrow(
      InvalidTransitionError
    );
    expect(() => assertValidTaskTransition("backlog", "done")).toThrow(
      InvalidTransitionError
    );
  });

  it("detects self-dependency and multi-hop circular dependencies", () => {
    const existing = new Map<string, string[]>([
      ["TASK-002", ["TASK-001"]],
      ["TASK-003", ["TASK-002"]],
    ]);

    expect(detectDependencyCycle("TASK-001", ["TASK-001"], existing)).toEqual([
      "TASK-001",
      "TASK-001",
    ]);
    expect(detectDependencyCycle("TASK-001", ["TASK-003"], existing)).toEqual([
      "TASK-001",
      "TASK-003",
      "TASK-002",
      "TASK-001",
    ]);
    expect(detectDependencyCycle("TASK-004", ["TASK-003"], existing)).toBeNull();
  });

  it("promotes backlog tasks only when all dependencies are done", () => {
    expect(shouldPromoteBacklogTask("backlog", ["done", "done"])).toBe(true);
    expect(shouldPromoteBacklogTask("backlog", ["done", "in_progress"])).toBe(
      false
    );
    expect(shouldPromoteBacklogTask("ready", ["done"])).toBe(false);
  });
});
