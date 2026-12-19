import { useCallback } from "react";
import {
  readErrorMessage,
  type HivemarkActionContext,
} from "./hivemark-store";
import {
  SAMPLE_DEPENDENCIES,
  SAMPLE_MARKDOWN_BY_SLUG,
  SAMPLE_SCOPES,
  buildVaultTreeFromNodes,
} from "./sample-data";
import type {
  CompleteTaskPayload,
  CreateTaskPayload,
  TaskDetails,
  TaskGitDiff,
  TaskPullRequestDetails,
  TaskItem,
} from "./types";

/**
 * Task lifecycle actions: details, create, claim, hand off, complete, release
 * and delete, plus model sync. Live mode calls the API; demo mode updates the
 * in-browser sample data with the same rules.
 */
export function useHivemarkTasks({
  mode,
  tasks,
  nodes,
  demoFolders,
  loadLiveState,
  setTasks,
  setNodes,
  setLogs,
  setVaultTree,
}: HivemarkActionContext) {
  const fetchTaskDetails = useCallback(
    async (taskId: string): Promise<TaskDetails> => {
      if (mode === "live") {
        const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}`);
        if (!res.ok) throw new Error("Could not load task details.");
        const json = (await res.json()) as Partial<TaskDetails>;
        return {
          dependencies: json.dependencies ?? [],
          markdown: json.markdown ?? null,
          scope: json.scope ?? [],
          checkpoints: json.checkpoints ?? [],
          pullRequests: json.pullRequests,
          events: json.events,
          git: json.git,
        };
      }
      return {
        dependencies: SAMPLE_DEPENDENCIES[taskId.toUpperCase()] ?? [],
        markdown: SAMPLE_MARKDOWN_BY_SLUG[taskId.toLowerCase()] ?? null,
        scope: SAMPLE_SCOPES[taskId.toUpperCase()] ?? [],
        checkpoints: [],
      };
    },
    [mode]
  );

  const fetchTaskGitDiff = useCallback(async (taskId: string): Promise<TaskGitDiff> => {
    const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/git-diff`);
    if (!res.ok) throw new Error("Could not load the Git diff.");
    return res.json() as Promise<TaskGitDiff>;
  }, []);

  const fetchTaskPullRequest = useCallback(async (taskId: string, linkId: string): Promise<TaskPullRequestDetails> => {
    const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/pull-requests/${encodeURIComponent(linkId)}`);
    if (!res.ok) throw new Error("Could not load GitHub details.");
    return res.json() as Promise<TaskPullRequestDetails>;
  }, []);

  const createTask = useCallback(
    async (payload: CreateTaskPayload): Promise<TaskItem> => {
      if (mode === "live") {
        const res = await fetch("/api/tasks", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = (await res.json()) as { task?: TaskItem; message?: string };
        if (!res.ok || !data.task) {
          throw new Error(data.message ?? "Failed to create task");
        }
        await loadLiveState();
        return data.task;
      }

      const maxNum = tasks.reduce((max, t) => {
        const m = t.id.match(/^TASK-(\d+)$/i);
        return m?.[1] ? Math.max(max, Number.parseInt(m[1], 10)) : max;
      }, 0);
      const id = `TASK-${String(maxNum + 1).padStart(3, "0")}`;
      const nowIso = new Date().toISOString();
      const newTask: TaskItem = {
        id,
        workspaceId: "ws-local",
        nodeId: `node-${id.toLowerCase()}`,
        title: payload.title,
        status: payload.dependsOn.length > 0 ? "backlog" : "ready",
        complexity: payload.complexity,
        preferredModel: null,
        resolvedModel: null,
        clusterSlug: payload.cluster?.toLowerCase() ?? null,
        assignee: null,
        claimedAt: null,
        leaseExpiresAt: null,
        evidenceRequired: payload.evidenceRequired,
        evidence: null,
        version: 1,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      SAMPLE_MARKDOWN_BY_SLUG[id.toLowerCase()] =
        `## Objective\n${payload.objective}\n`;
      SAMPLE_DEPENDENCIES[id] = payload.dependsOn;
      if (payload.scope && payload.scope.length > 0) {
        SAMPLE_SCOPES[id] = payload.scope;
      }

      setTasks((prev) => [...prev, newTask]);
      const nextNodes = [
        ...nodes,
        {
          id: newTask.nodeId,
          workspaceId: "ws-local",
          slug: id.toLowerCase(),
          relPath: `tasks/${id}.md`,
          nodeType: "task" as const,
          title: payload.title,
          contentHash: id,
          wordCount: payload.objective.split(/\s+/).length,
        },
      ];
      setNodes(nextNodes);
      setVaultTree(buildVaultTreeFromNodes(nextNodes, demoFolders));
      setLogs((prev) => [
        {
          id: `log-${Date.now()}`,
          taskId: id,
          agentId: "dashboard",
          model: null,
          action: "task.created",
          payload: { status: newTask.status, complexity: newTask.complexity },
          createdAt: nowIso,
        },
        ...prev,
      ]);
      return newTask;
    },
    [demoFolders, loadLiveState, mode, nodes, tasks]
  );

  const claimTask = useCallback(
    async (
      agentId: string,
      currentModel: string,
      taskId?: string
    ): Promise<TaskItem | null> => {
      if (mode === "live") {
        const res = await fetch("/api/tasks/claim", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            agentId,
            currentModel,
            ...(taskId ? { taskId } : {}),
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          claimed: boolean;
          task?: TaskItem;
          message?: string;
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.message || data.error || "Failed to claim task");
        }
        await loadLiveState();
        return data.task ?? null;
      }

      const ready = taskId
        ? tasks.find((t) => t.id === taskId && t.status === "ready")
        : tasks.find((t) => t.status === "ready");
      if (!ready) return null;
      const nowMs = Date.now();
      const updated: TaskItem = {
        ...ready,
        status: "claimed",
        assignee: agentId,
        resolvedModel: currentModel,
        claimedAt: new Date(nowMs).toISOString(),
        leaseExpiresAt: new Date(nowMs + 30 * 60_000).toISOString(),
      };
      setTasks((prev) => prev.map((t) => (t.id === ready.id ? updated : t)));
      return updated;
    },
    [loadLiveState, mode, tasks]
  );

  const handoffTask = useCallback(
    async (
      taskId: string,
      notes: string,
      nextComplexity?: TaskItem["complexity"]
    ) => {
      if (mode === "live") {
        const res = await fetch(
          `/api/tasks/${encodeURIComponent(taskId)}/handoff`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              agentId: "dashboard",
              notes,
              ...(nextComplexity ? { nextComplexity } : {}),
            }),
          }
        );
        if (!res.ok) {
          throw new Error(await readErrorMessage(res, "Failed to hand off task"));
        }
        await loadLiveState();
        return;
      }

      const nowIso = new Date().toISOString();
      setTasks((prev) =>
        prev.map((t) =>
          t.id === taskId
            ? {
                ...t,
                status: "ready",
                complexity: nextComplexity ?? t.complexity,
                assignee: null,
                claimedAt: null,
                leaseExpiresAt: null,
                updatedAt: nowIso,
              }
            : t
        )
      );
      setLogs((prev) => [
        {
          id: `log-${Date.now()}`,
          taskId,
          agentId: "dashboard",
          model: null,
          action: "task.handed_off",
          payload: { notes, nextComplexity },
          createdAt: nowIso,
        },
        ...prev,
      ]);
    },
    [loadLiveState, mode]
  );

  const completeTask = useCallback(
    async (
      taskId: string,
      payload: CompleteTaskPayload
    ): Promise<{ task: TaskItem; unlockedTaskIds: string[] }> => {
      if (mode === "live") {
        const res = await fetch(
          `/api/tasks/${encodeURIComponent(taskId)}/complete`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          }
        );
        const data = (await res.json()) as {
          task?: TaskItem;
          unlockedTaskIds?: string[];
          message?: string;
          failures?: Array<{ requirement: string; reason: string }>;
        };
        if (!res.ok || !data.task) {
          const detail = data.failures?.map((f) => f.reason).join("; ");
          throw new Error(detail || data.message || "Evidence Gate rejected");
        }
        await loadLiveState();
        return {
          task: data.task,
          unlockedTaskIds: data.unlockedTaskIds ?? [],
        };
      }

      // Demo mode mirrors Evidence Gate rules cleanly
      const sha = payload.evidence.git_commit.commitSha.trim();
      if (!/^[0-9a-f]{7,40}$/i.test(sha)) {
        throw new Error(
          "[git_commit] Commit SHA must be 7-40 hexadecimal characters"
        );
      }
      const summary = payload.evidence.test_output.summary.trim().toLowerCase();
      if (
        summary.length < 6 ||
        ["ok", "pass", "passed", "tests passed"].includes(summary)
      ) {
        throw new Error(
          "[test_output] Include concrete test counts (e.g. '16 passed (16)')"
        );
      }

      const target = tasks.find((t) => t.id === taskId);
      if (!target) throw new Error(`Task not found: ${taskId}`);
      const nowIso = new Date().toISOString();
      const completed: TaskItem = {
        ...target,
        status: "done",
        assignee: payload.agentId,
        leaseExpiresAt: null,
        evidence: {
          ...payload.evidence,
          verifiedAt: nowIso,
        },
        updatedAt: nowIso,
      };
      const doneIds = new Set(
        tasks.filter((t) => t.status === "done").map((t) => t.id)
      );
      doneIds.add(taskId);
      const unlocked = tasks
        .filter((t) => {
          if (t.status !== "backlog") return false;
          const deps = SAMPLE_DEPENDENCIES[t.id] ?? [];
          return deps.includes(taskId) && deps.every((d) => doneIds.has(d));
        })
        .map((t) => t.id);
      const unlockedSet = new Set(unlocked);
      setTasks((prev) =>
        prev.map((t) => {
          if (t.id === taskId) return completed;
          if (unlockedSet.has(t.id)) {
            return { ...t, status: "ready", updatedAt: nowIso };
          }
          return t;
        })
      );
      setLogs((prev) => [
        {
          id: `log-${Date.now()}`,
          taskId,
          agentId: payload.agentId,
          model: target.resolvedModel,
          action: "task.completed",
          payload: { commitSha: sha, testSummary: payload.evidence.test_output.summary },
          createdAt: nowIso,
        },
        ...prev,
      ]);
      return { task: completed, unlockedTaskIds: unlocked };
    },
    [loadLiveState, mode, tasks]
  );

  const releaseLock = useCallback(
    async (taskId: string) => {
      if (mode === "live") {
        const res = await fetch(
          `/api/tasks/${encodeURIComponent(taskId)}/release-lock`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ actorId: "dashboard" }),
          }
        );
        if (!res.ok) {
          throw new Error(
            await readErrorMessage(res, `Failed to release lock on ${taskId}`)
          );
        }
        await loadLiveState();
        return;
      }
      setTasks((prev) =>
        prev.map((t) =>
          t.id === taskId
            ? {
                ...t,
                status: "ready",
                assignee: null,
                claimedAt: null,
                leaseExpiresAt: null,
              }
            : t
        )
      );
    },
    [loadLiveState, mode]
  );

  const deleteTask = useCallback(
    async (taskId: string) => {
      if (mode === "live") {
        const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}`, {
          method: "DELETE",
          credentials: "same-origin",
        });
        if (!res.ok) {
          throw new Error(
            await readErrorMessage(res, `Failed to delete ${taskId}`)
          );
        }
        await loadLiveState();
        return;
      }
      const relPath = `tasks/${taskId.toUpperCase()}.md`;
      setTasks((prev) => prev.filter((t) => t.id !== taskId));
      const nextNodes = nodes.filter((n) => n.relPath !== relPath);
      setNodes(nextNodes);
      setVaultTree(buildVaultTreeFromNodes(nextNodes, demoFolders));
    },
    [demoFolders, loadLiveState, mode, nodes]
  );

  const syncModels = useCallback(async () => {
    if (mode === "live") {
      const res = await fetch("/api/models/sync", { method: "POST" });
      if (!res.ok) {
        throw new Error(await readErrorMessage(res, "Failed to sync models"));
      }
      await loadLiveState();
    }
  }, [loadLiveState, mode]);

  return {
    fetchTaskDetails,
    fetchTaskGitDiff,
    fetchTaskPullRequest,
    createTask,
    claimTask,
    handoffTask,
    completeTask,
    releaseLock,
    deleteTask,
    syncModels,
  };
}
