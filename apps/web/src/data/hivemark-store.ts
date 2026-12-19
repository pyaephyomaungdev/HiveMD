import type { Dispatch, SetStateAction } from "react";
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
  TaskPullRequestDetails,
  TaskItem,
  UpdateInfo,
  VaultAssetResult,
  VaultRenameResult,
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
  fetchTaskPullRequest: (taskId: string, linkId: string) => Promise<TaskPullRequestDetails>;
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

export const IS_DEMO_SITE = import.meta.env.VITE_DEMO_SITE === "true";

export async function readErrorMessage(
  res: Response,
  fallback: string
): Promise<string> {
  const data = (await res.json().catch(() => ({}))) as {
    message?: string;
    error?: string;
  };
  return data.message || data.error || fallback;
}

/** Shared state the store's action hooks read and update. */
export interface HivemarkActionContext {
  mode: "live" | "demo";
  tasks: TaskItem[];
  nodes: GraphNodeItem[];
  demoFolders: string[];
  loadLiveState: () => Promise<boolean>;
  setTasks: Dispatch<SetStateAction<TaskItem[]>>;
  setNodes: Dispatch<SetStateAction<GraphNodeItem[]>>;
  setLogs: Dispatch<SetStateAction<AgentLogItem[]>>;
  setVaultTree: Dispatch<SetStateAction<VaultTreeEntry[]>>;
  setDemoFolders: Dispatch<SetStateAction<string[]>>;
}
