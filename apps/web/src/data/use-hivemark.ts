import { useCallback, useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import {
  IS_DEMO_SITE,
  readErrorMessage,
  type HivemarkStore,
} from "./hivemark-store";
import {
  SAMPLE_EDGES,
  SAMPLE_LOGS,
  SAMPLE_MODELS,
  SAMPLE_NODES,
  SAMPLE_TASKS,
  buildVaultTreeFromNodes,
} from "./sample-data";
import type {
  AgentLogItem,
  AuthSessionInfo,
  GraphEdgeItem,
  GraphNodeItem,
  HealthInfo,
  ModelItem,
  TaskItem,
  UpdateInfo,
  VaultTreeEntry,
} from "./types";
import { useHivemarkTasks } from "./use-hivemark-tasks";
import { useHivemarkTokens } from "./use-hivemark-tokens";
import { useHivemarkVault } from "./use-hivemark-vault";

export type { HivemarkStore } from "./hivemark-store";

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
        fetch("/api/tasks?attention=1", { credentials: "same-origin" }),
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


  const actionContext = {
    mode,
    tasks,
    nodes,
    demoFolders,
    loadLiveState,
    setTasks,
    setNodes,
    setLogs,
    setVaultTree,
    setDemoFolders,
  };
  const tokenActions = useHivemarkTokens();
  const taskActions = useHivemarkTasks(actionContext);
  const vaultActions = useHivemarkVault(actionContext);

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
    ...tokenActions,
    ...vaultActions,
    ...taskActions,
  };
}
