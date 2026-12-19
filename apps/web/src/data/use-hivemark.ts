import { useCallback, useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import {
  SAMPLE_DEPENDENCIES,
  SAMPLE_SCOPES,
  SAMPLE_EDGES,
  SAMPLE_LOGS,
  SAMPLE_MARKDOWN_BY_SLUG,
  SAMPLE_MODELS,
  SAMPLE_NODES,
  SAMPLE_TASKS,
  buildVaultTreeFromNodes,
} from "./sample-data";
import type {
  AgentLogItem,
  AuthSessionInfo,
  CompleteTaskPayload,
  CreateTaskPayload,
  GraphEdgeItem,
  GraphNodeItem,
  HealthInfo,
  ModelItem,
  TaskDetails,
  TaskGitDiff,
  TaskItem,
  UpdateInfo,
  VaultAssetResult,
  VaultRenameResult,
  VaultSearchMatch,
  VaultSearchResult,
  VaultTreeEntry,
  WorkspaceRole,
  WorkspaceTokenItem,
} from "./types";

export interface HivemarkStore {
  mode: "live" | "demo";
  loading: boolean;
  health: HealthInfo | null;
  updateInfo: UpdateInfo | null;
  authSession: AuthSessionInfo | null;
  authRequired: boolean;
  tasks: TaskItem[];
  nodes: GraphNodeItem[];
  edges: GraphEdgeItem[];
  logs: AgentLogItem[];
  models: ModelItem[];
  vaultTree: VaultTreeEntry[];
  refresh: () => Promise<void>;
  enterDemoMode: () => void;
  signInWithToken: (token: string) => Promise<void>;
  signOut: () => Promise<void>;
  listWorkspaceTokens: () => Promise<WorkspaceTokenItem[]>;
  createWorkspaceToken: (input: {
    name: string;
    role: WorkspaceRole;
    expiresInDays?: number | null;
  }) => Promise<{ token: WorkspaceTokenItem; rawToken: string }>;
  revokeWorkspaceToken: (id: string) => Promise<void>;
  fetchNodeMarkdown: (slug: string) => Promise<string | null>;
  readVaultFile: (relPath: string) => Promise<string>;
  saveVaultFile: (relPath: string, content: string) => Promise<void>;
  createVaultFile: (relPath: string, content: string) => Promise<void>;
  deleteVaultFile: (relPath: string) => Promise<void>;
  createVaultFolder: (relPath: string) => Promise<void>;
  searchVaultContent: (query: string) => Promise<VaultSearchResult[]>;
  renameVaultFile: (
    fromRelPath: string,
    toRelPath: string
  ) => Promise<VaultRenameResult>;
  uploadVaultAsset: (
    filename: string,
    mimeType: string,
    dataBase64: string
  ) => Promise<VaultAssetResult>;
  fetchTaskDetails: (taskId: string) => Promise<TaskDetails>;
  fetchTaskGitDiff: (taskId: string) => Promise<TaskGitDiff>;
  createTask: (payload: CreateTaskPayload) => Promise<TaskItem>;
  claimTask: (
    agentId: string,
    currentModel: string,
    taskId?: string
  ) => Promise<TaskItem | null>;
  handoffTask: (
    taskId: string,
    notes: string,
    nextComplexity?: TaskItem["complexity"]
  ) => Promise<void>;
  completeTask: (
    taskId: string,
    payload: CompleteTaskPayload
  ) => Promise<{ task: TaskItem; unlockedTaskIds: string[] }>;
  releaseLock: (taskId: string) => Promise<void>;
  deleteTask: (taskId: string) => Promise<void>;
  syncModels: () => Promise<void>;
}

const IS_DEMO_SITE = import.meta.env.VITE_DEMO_SITE === "true";

async function readErrorMessage(res: Response, fallback: string): Promise<string> {
  const data = (await res.json().catch(() => ({}))) as {
    message?: string;
    error?: string;
  };
  return data.message || data.error || fallback;
}

export function useHivemark(): HivemarkStore {
  const [mode, setMode] = useState<"live" | "demo">("demo");
  const [loading, setLoading] = useState(true);
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [authSession, setAuthSession] = useState<AuthSessionInfo | null>(null);
  const [authRequired, setAuthRequired] = useState(false);
  const [demoOverride, setDemoOverride] = useState(false);
  const demoInitializedRef = useRef(false);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [nodes, setNodes] = useState<GraphNodeItem[]>([]);
  const [edges, setEdges] = useState<GraphEdgeItem[]>([]);
  const [logs, setLogs] = useState<AgentLogItem[]>([]);
  const [models, setModels] = useState<ModelItem[]>([]);
  const [demoFolders, setDemoFolders] = useState<string[]>([
    "clusters",
    "knowledge",
    "tasks",
    "logs",
  ]);
  const [vaultTree, setVaultTree] = useState<VaultTreeEntry[]>([]);

  const loadLiveState = useCallback(async (): Promise<boolean> => {
    if (IS_DEMO_SITE) return false;
    try {
      const healthRes = await fetch("/api/health", {
        credentials: "same-origin",
      });
      if (!healthRes.ok) return false;
      const healthJson = (await healthRes.json()) as HealthInfo;

      const authRes = await fetch("/api/auth/me", {
        credentials: "same-origin",
      }).catch(() => null);
      const authJson: AuthSessionInfo =
        authRes && authRes.ok
          ? ((await authRes.json()) as AuthSessionInfo)
          : {
              authenticated: healthJson.authMode === "local",
              authMode: healthJson.authMode,
              role: healthJson.authMode === "local" ? "admin" : null,
              subject: healthJson.authMode === "local" ? "local-user" : null,
            };

      setHealth(healthJson);
      setAuthSession(authJson);

      if (authJson.authMode !== "local" && !authJson.authenticated) {
        if (demoOverride) {
          setAuthRequired(false);
          return false;
        }
        setAuthRequired(true);
        setMode("live");
        return true;
      }

      setAuthRequired(false);

      const [tasksRes, graphRes, modelsRes, logsRes, treeRes] = await Promise.all([
        fetch("/api/tasks", { credentials: "same-origin" }),
        fetch("/api/graph", { credentials: "same-origin" }),
        fetch("/api/models", { credentials: "same-origin" }),
        fetch("/api/logs?limit=100", { credentials: "same-origin" }),
        fetch("/api/vault/tree", { credentials: "same-origin" }),
      ]);

      if (!tasksRes.ok || !graphRes.ok || !modelsRes.ok || !logsRes.ok) {
        return false;
      }

      const tasksJson = (await tasksRes.json()) as { tasks: TaskItem[] };
      const graphJson = (await graphRes.json()) as {
        nodes: GraphNodeItem[];
        edges: GraphEdgeItem[];
      };
      const modelsJson = (await modelsRes.json()) as { models: ModelItem[] };
      const logsJson = (await logsRes.json()) as { logs: AgentLogItem[] };
      const treeJson = treeRes.ok
        ? ((await treeRes.json()) as { tree: VaultTreeEntry[] })
        : { tree: buildVaultTreeFromNodes(graphJson.nodes) };

      setTasks(tasksJson.tasks);
      setNodes(graphJson.nodes);
      setEdges(graphJson.edges);
      setModels(modelsJson.models);
      setLogs(logsJson.logs);
      setVaultTree(treeJson.tree);
      setMode("live");
      return true;
    } catch {
      return false;
    }
  }, [demoOverride]);

  const refresh = useCallback(async () => {
    setLoading(true);
    const connected = await loadLiveState();
    if (!connected) {
      setMode("demo");
      setAuthRequired(false);
      if (!demoInitializedRef.current) {
        demoInitializedRef.current = true;
        setTasks(SAMPLE_TASKS);
        setNodes(SAMPLE_NODES);
        setEdges(SAMPLE_EDGES);
        setLogs(SAMPLE_LOGS);
        setModels(SAMPLE_MODELS);
        setVaultTree(
          buildVaultTreeFromNodes(SAMPLE_NODES, [
            "clusters",
            "knowledge",
            "tasks",
            "logs",
          ])
        );
      }
    }
    setLoading(false);
  }, [loadLiveState]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (
      mode !== "live" ||
      authRequired ||
      health?.dialect === "d1" ||
      typeof window === "undefined"
    ) {
      return;
    }

    let socket: Socket | null = null;
    let eventSource: EventSource | null = null;
    let disposed = false;

    const connectSocketIo = () => {
      if (disposed || socket) return;
      socket = io("/events", {
        transports: ["websocket"],
        reconnectionAttempts: 2,
        autoConnect: true,
      });
      socket.on("hivemark:event", () => {
        void loadLiveState();
      });
      socket.on("connect_error", () => {
        socket?.disconnect();
      });
    };

    if (typeof EventSource !== "undefined") {
      eventSource = new EventSource("/api/events");
      eventSource.onmessage = (ev) => {
        try {
          const data = JSON.parse(ev.data) as { type?: string };
          if (data.type === "connected") return;
        } catch {
          // Non-JSON payload still triggers a refresh
        }
        void loadLiveState();
      };
      eventSource.onerror = () => {
        eventSource?.close();
        eventSource = null;
        connectSocketIo();
      };
    } else {
      connectSocketIo();
    }

    return () => {
      disposed = true;
      eventSource?.close();
      socket?.disconnect();
    };
  }, [authRequired, health?.dialect, loadLiveState, mode]);

  useEffect(() => {
    if (mode !== "live") return;
    let cancelled = false;
    void fetch("/api/system/version", { credentials: "same-origin" })
      .then((res) => (res.ok ? (res.json() as Promise<UpdateInfo>) : null))
      .then((info) => {
        if (!cancelled && info) setUpdateInfo(info);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [mode]);

  useEffect(() => {
    if (
      mode !== "live" ||
      health?.dialect !== "d1" ||
      authRequired ||
      typeof document === "undefined"
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadLiveState();
      }
    }, 12_000);
    return () => window.clearInterval(timer);
  }, [authRequired, health?.dialect, loadLiveState, mode]);

  const enterDemoMode = useCallback(() => {
    setDemoOverride(true);
    setAuthRequired(false);
    setMode("demo");
  }, []);

  const signInWithToken = useCallback(
    async (token: string) => {
      const res = await fetch("/api/auth/session", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      if (!res.ok) {
        throw new Error(await readErrorMessage(res, "Invalid workspace token"));
      }
      setDemoOverride(false);
      setAuthRequired(false);
      await refresh();
    },
    [refresh]
  );

  const signOut = useCallback(async () => {
    await fetch("/api/auth/session", {
      method: "DELETE",
      credentials: "same-origin",
    });
    setDemoOverride(false);
    await refresh();
  }, [refresh]);

  const listWorkspaceTokens = useCallback(async (): Promise<
    WorkspaceTokenItem[]
  > => {
    const res = await fetch("/api/auth/tokens", {
      credentials: "same-origin",
    });
    if (!res.ok) {
      throw new Error("Failed to list workspace tokens");
    }
    const json = (await res.json()) as { tokens: WorkspaceTokenItem[] };
    return json.tokens;
  }, []);

  const createWorkspaceToken = useCallback(
    async (input: {
      name: string;
      role: WorkspaceRole;
      expiresInDays?: number | null;
    }): Promise<{ token: WorkspaceTokenItem; rawToken: string }> => {
      const res = await fetch("/api/auth/tokens", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const json = (await res.json().catch(() => ({}))) as {
        token?: WorkspaceTokenItem;
        rawToken?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok || !json.token || !json.rawToken) {
        throw new Error(
          json.message || json.error || "Failed to create workspace token"
        );
      }
      return { token: json.token, rawToken: json.rawToken };
    },
    []
  );

  const revokeWorkspaceToken = useCallback(async (id: string) => {
    const res = await fetch(`/api/auth/tokens/${encodeURIComponent(id)}`, {
      method: "DELETE",
      credentials: "same-origin",
    });
    if (!res.ok) {
      throw new Error("Failed to revoke workspace token");
    }
  }, []);

  const fetchNodeMarkdown = useCallback(
    async (slug: string): Promise<string | null> => {
      if (mode === "live") {
        const res = await fetch(`/api/nodes/${encodeURIComponent(slug)}`);
        if (!res.ok) return null;
        const json = (await res.json()) as { content: string | null };
        return json.content;
      }
      return SAMPLE_MARKDOWN_BY_SLUG[slug.toLowerCase()] ?? null;
    },
    [mode]
  );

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

  const readVaultFile = useCallback(
    async (relPath: string): Promise<string> => {
      if (mode === "live") {
        const res = await fetch(
          `/api/vault/file?path=${encodeURIComponent(relPath)}`
        );
        const data = (await res.json().catch(() => ({}))) as {
          content?: string;
          message?: string;
          error?: string;
        };
        if (!res.ok || typeof data.content !== "string") {
          throw new Error(
            data.message || data.error || `Failed to read ${relPath}`
          );
        }
        return data.content;
      }
      const node = nodes.find((n) => n.relPath === relPath);
      const slug =
        node?.slug ??
        relPath.split("/").pop()?.replace(/\.md$/i, "").toLowerCase() ??
        "";
      return SAMPLE_MARKDOWN_BY_SLUG[slug] ?? "";
    },
    [mode, nodes]
  );

  const saveVaultFile = useCallback(
    async (relPath: string, content: string): Promise<void> => {
      if (mode === "live") {
        const res = await fetch("/api/vault/file", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ relPath, content }),
        });
        if (!res.ok) {
          throw new Error(await readErrorMessage(res, `Failed to save ${relPath}`));
        }
        await loadLiveState();
        return;
      }
      const slug =
        relPath.split("/").pop()?.replace(/\.md$/i, "").toLowerCase() ?? "";
      SAMPLE_MARKDOWN_BY_SLUG[slug] = content;
    },
    [loadLiveState, mode]
  );

  const createVaultFile = useCallback(
    async (relPath: string, content: string): Promise<void> => {
      if (mode === "live") {
        const res = await fetch("/api/vault/file", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ relPath, content }),
        });
        if (!res.ok) {
          throw new Error(await readErrorMessage(res, `Failed to create ${relPath}`));
        }
        await loadLiveState();
        return;
      }

      const normalized = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
      const slug =
        normalized.split("/").pop()?.replace(/\.md$/i, "").toLowerCase() ?? "";
      SAMPLE_MARKDOWN_BY_SLUG[slug] = content;
      const newNode: GraphNodeItem = {
        id: `node-${slug}-${Date.now()}`,
        workspaceId: "ws-local",
        slug,
        relPath: normalized,
        nodeType: normalized.startsWith("clusters/")
          ? "cluster"
          : normalized.startsWith("tasks/")
            ? "task"
            : "knowledge",
        title: slug,
        contentHash: String(Date.now()),
        wordCount: content.split(/\s+/).length,
      };
      const nextNodes = [...nodes, newNode];
      setNodes(nextNodes);
      setVaultTree(buildVaultTreeFromNodes(nextNodes, demoFolders));
    },
    [demoFolders, loadLiveState, mode, nodes]
  );

  const deleteVaultFile = useCallback(
    async (relPath: string): Promise<void> => {
      if (mode === "live") {
        const res = await fetch(
          `/api/vault/file?path=${encodeURIComponent(relPath)}`,
          { method: "DELETE" }
        );
        if (!res.ok) {
          throw new Error(await readErrorMessage(res, `Failed to delete ${relPath}`));
        }
        await loadLiveState();
        return;
      }
      const nextNodes = nodes.filter((n) => n.relPath !== relPath);
      setNodes(nextNodes);
      setVaultTree(buildVaultTreeFromNodes(nextNodes, demoFolders));
    },
    [demoFolders, loadLiveState, mode, nodes]
  );

  const createVaultFolder = useCallback(
    async (relPath: string): Promise<void> => {
      if (mode === "live") {
        const res = await fetch("/api/vault/folder", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ relPath }),
        });
        if (!res.ok) {
          throw new Error(
            await readErrorMessage(res, `Failed to create folder ${relPath}`)
          );
        }
        await loadLiveState();
        return;
      }
      const nextFolders = Array.from(new Set([...demoFolders, relPath]));
      setDemoFolders(nextFolders);
      setVaultTree(buildVaultTreeFromNodes(nodes, nextFolders));
    },
    [demoFolders, loadLiveState, mode, nodes]
  );

  const searchVaultContent = useCallback(
    async (query: string): Promise<VaultSearchResult[]> => {
      const q = query.trim().toLowerCase();
      if (!q) return [];
      if (mode === "live") {
        const res = await fetch(
          `/api/vault/search?q=${encodeURIComponent(query)}`
        );
        if (!res.ok) {
          throw new Error("Failed to search vault content");
        }
        const data = (await res.json()) as { results: VaultSearchResult[] };
        return data.results;
      }

      const results: VaultSearchResult[] = [];
      for (const node of nodes) {
        if (node.nodeType === "phantom") continue;
        const raw = SAMPLE_MARKDOWN_BY_SLUG[node.slug] ?? "";
        const lines = raw.split(/\r?\n/);
        const matches: VaultSearchMatch[] = [];
        for (let i = 0; i < lines.length; i += 1) {
          const lineText = lines[i] ?? "";
          if (lineText.toLowerCase().includes(q)) {
            matches.push({ line: i + 1, text: lineText.trim().slice(0, 160) });
            if (matches.length >= 5) break;
          }
        }
        if (
          matches.length > 0 ||
          node.relPath.toLowerCase().includes(q) ||
          node.title.toLowerCase().includes(q)
        ) {
          results.push({
            relPath: node.relPath,
            slug: node.slug,
            title: node.title,
            nodeType: node.nodeType,
            matches,
          });
        }
      }
      return results;
    },
    [mode, nodes]
  );

  const renameVaultFile = useCallback(
    async (
      fromRelPath: string,
      toRelPath: string
    ): Promise<VaultRenameResult> => {
      if (mode === "live") {
        const res = await fetch("/api/vault/rename", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ fromRelPath, toRelPath }),
        });
        const data = (await res.json().catch(() => ({}))) as VaultRenameResult & {
          message?: string;
          error?: string;
        };
        if (!res.ok) {
          throw new Error(
            data.message || data.error || "Failed to rename vault file"
          );
        }
        await loadLiveState();
        return data;
      }

      const normalizedFrom = fromRelPath.replace(/\\/g, "/").replace(/^\/+/, "");
      const normalizedTo = toRelPath.replace(/\\/g, "/").replace(/^\/+/, "");
      const oldSlug =
        normalizedFrom.split("/").pop()?.replace(/\.md$/i, "").toLowerCase() ??
        "";
      const newSlug =
        normalizedTo.split("/").pop()?.replace(/\.md$/i, "").toLowerCase() ??
        "";

      if (oldSlug && newSlug && oldSlug !== newSlug) {
        const existingBody = SAMPLE_MARKDOWN_BY_SLUG[oldSlug];
        if (existingBody !== undefined) {
          delete SAMPLE_MARKDOWN_BY_SLUG[oldSlug];
          SAMPLE_MARKDOWN_BY_SLUG[newSlug] = existingBody;
        }
      }

      const updatedFiles: string[] = [];
      if (oldSlug !== newSlug) {
        for (const node of nodes) {
          if (node.nodeType === "phantom") continue;
          const slugKey = node.relPath === normalizedFrom ? newSlug : node.slug;
          const body = SAMPLE_MARKDOWN_BY_SLUG[slugKey];
          if (!body) continue;
          let changed = false;
          const rewritten = body.replace(
            /\[\[([^[\]\r\n]+)\]\]/g,
            (full, inner: string) => {
              const [targetAndHeading, aliasPart] = inner.split("|");
              const [targetPart, headingPart] = (targetAndHeading ?? "").split(
                "#"
              );
              const clean = (targetPart ?? "")
                .trim()
                .replace(/\.md$/i, "")
                .toLowerCase();
              if (clean !== oldSlug) return full;
              changed = true;
              const headingSuffix =
                headingPart !== undefined ? `#${headingPart}` : "";
              const aliasSuffix =
                aliasPart !== undefined ? `|${aliasPart}` : "";
              return `[[${newSlug}${headingSuffix}${aliasSuffix}]]`;
            }
          );
          if (changed) {
            SAMPLE_MARKDOWN_BY_SLUG[slugKey] = rewritten;
            updatedFiles.push(
              node.relPath === normalizedFrom ? normalizedTo : node.relPath
            );
          }
        }
      }

      const nextNodes = nodes.map((n) =>
        n.relPath === normalizedFrom
          ? {
              ...n,
              relPath: normalizedTo,
              slug: newSlug || n.slug,
              title: newSlug || n.title,
            }
          : n
      );
      setNodes(nextNodes);
      setVaultTree(buildVaultTreeFromNodes(nextNodes, demoFolders));

      return {
        fromRelPath: normalizedFrom,
        toRelPath: normalizedTo,
        oldSlug,
        newSlug,
        updatedFiles,
      };
    },
    [demoFolders, loadLiveState, mode, nodes]
  );

  const uploadVaultAsset = useCallback(
    async (
      filename: string,
      mimeType: string,
      dataBase64: string
    ): Promise<VaultAssetResult> => {
      if (mode === "live") {
        const res = await fetch("/api/vault/asset", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ filename, mimeType, dataBase64 }),
        });
        const data = (await res.json().catch(() => ({}))) as VaultAssetResult & {
          message?: string;
          error?: string;
        };
        if (!res.ok) {
          throw new Error(
            data.message || data.error || "Failed to upload image asset"
          );
        }
        return data;
      }

      const stripped = dataBase64.replace(
        /^data:image\/[a-z0-9.+-]+;base64,/i,
        ""
      );
      const relPath = `assets/${Date.now()}-${filename.replace(/[^a-z0-9._-]+/gi, "-")}`;
      return {
        relPath,
        url: `data:${mimeType};base64,${stripped}`,
        mimeType,
        sizeBytes: Math.floor((stripped.length * 3) / 4),
      };
    },
    [mode]
  );

  return {
    mode,
    loading,
    health,
    updateInfo,
    authSession,
    authRequired,
    tasks,
    nodes,
    edges,
    logs,
    models,
    vaultTree,
    refresh,
    enterDemoMode,
    signInWithToken,
    signOut,
    listWorkspaceTokens,
    createWorkspaceToken,
    revokeWorkspaceToken,
    fetchNodeMarkdown,
    readVaultFile,
    saveVaultFile,
    createVaultFile,
    deleteVaultFile,
    createVaultFolder,
    searchVaultContent,
    renameVaultFile,
    uploadVaultAsset,
    fetchTaskDetails,
    fetchTaskGitDiff,
    createTask,
    claimTask,
    handoffTask,
    completeTask,
    releaseLock,
    deleteTask,
    syncModels,
  };
}
