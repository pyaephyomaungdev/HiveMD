import type {
  EdgeType,
  EvidencePayload,
  EvidenceRequirement,
  NodeType,
  SubgraphResult,
  TaskComplexity,
  TaskPullRequestSnapshot,
  TaskStatus,
} from "@hivemark/core";

export interface WorkspaceRecord {
  id: string;
  slug: string;
  name: string;
  vaultPath: string;
  clerkOrgId: string | null;
  createdAt: Date;
}

export interface NodeRecord {
  id: string;
  workspaceId: string;
  slug: string;
  relPath: string;
  nodeType: NodeType;
  title: string;
  contentHash: string;
  frontmatter: Record<string, unknown>;
  wordCount: number;
  mtimeMs: number;
  updatedAt: Date;
}

export interface EdgeRecord {
  id: string;
  workspaceId: string;
  sourceNodeId: string;
  targetNodeId: string;
  edgeType: EdgeType;
  contextSnippet: string | null;
}

export interface TaskRecord {
  id: string;
  workspaceId: string;
  nodeId: string;
  title: string;
  status: TaskStatus;
  complexity: TaskComplexity;
  preferredModel: string | null;
  resolvedModel: string | null;
  clusterSlug: string | null;
  assignee: string | null;
  claimedAt: Date | null;
  leaseExpiresAt: Date | null;
  evidenceRequired: EvidenceRequirement[];
  evidence: EvidencePayload | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface AgentLogRecord {
  id: string;
  workspaceId: string;
  taskId: string | null;
  agentId: string;
  model: string | null;
  action: string;
  payload: Record<string, unknown>;
  createdAt: Date;
}

export interface AppendLogInput {
  workspaceId: string;
  taskId?: string | null;
  agentId: string;
  model?: string | null;
  action: string;
  payload?: Record<string, unknown>;
  /** When present, insert only while this agent still holds this specific lease. */
  leaseClaimedAt?: Date;
}

export interface ListLogsOptions {
  taskId?: string;
  agentId?: string;
  action?: string;
  id?: string;
  limit?: number;
}

export interface ModelCatalogRecord {
  modelId: string;
  provider: string;
  displayName: string;
  inputPricePerM: number;
  outputPricePerM: number;
  tier: TaskComplexity;
  contextWindow: number;
  capabilities: Record<string, unknown>;
  syncedAt: Date;
}

export interface UpsertNodeInput {
  workspaceId: string;
  slug: string;
  relPath: string;
  nodeType: NodeType;
  title: string;
  contentHash: string;
  frontmatter: Record<string, unknown>;
  wordCount: number;
  mtimeMs: number;
}

export interface SyncNodeEdgesInput {
  workspaceId: string;
  sourceNodeId: string;
  edges: Array<{
    targetSlug: string;
    edgeType: EdgeType;
    contextSnippet?: string | null;
  }>;
}

export interface CreateTaskInput {
  workspaceId: string;
  id?: string;
  nodeId: string;
  title: string;
  complexity: TaskComplexity;
  preferredModel?: string | null;
  clusterSlug?: string | null;
  dependsOnTaskIds?: string[];
  evidenceRequired?: EvidenceRequirement[];
  status?: TaskStatus;
}

export interface UpsertTaskFromMarkdownInput {
  workspaceId: string;
  id: string;
  nodeId: string;
  title: string;
  status: TaskStatus;
  complexity: TaskComplexity;
  preferredModel: string | null;
  resolvedModel: string | null;
  clusterSlug: string | null;
  assignee: string | null;
  dependsOnTaskIds: string[];
  evidenceRequired: EvidenceRequirement[];
}

export interface ClaimNextTaskInput {
  workspaceId: string;
  agentId: string;
  taskId?: string;
  resolvedModel?: string | null;
  /** Keep the task's model while provisioning resources for the claim. */
  preserveResolvedModel?: boolean;
  allowedComplexities?: TaskComplexity[];
  leaseTtlMinutes?: number;
  clusterSlug?: string;
  /** Ready tasks that must not be claimed (e.g. blocked by a path-scope lock). */
  excludeTaskIds?: string[];
  /** Scope decisions from the preflight read, validated by the claim statement. */
  scopeSnapshot?: ClaimScopeSnapshot;
}

export interface ClaimScopeSnapshot {
  nodes: Record<string, { type: NodeType; scope: unknown }>;
  tasks: Record<string, string>;
  active: Record<string, string>;
  blocked: Record<string, true>;
}

export interface HandoffTaskInput {
  workspaceId: string;
  taskId: string;
  agentId: string;
  nextComplexity?: TaskComplexity;
  notes: string;
  targetStatus?: Extract<TaskStatus, "ready" | "review">;
  leaseClaimedAt?: Date;
  force?: boolean;
}

export interface CompleteTaskInput {
  workspaceId: string;
  taskId: string;
  agentId: string;
  resolvedModel?: string | null;
  evidence: EvidencePayload;
  force?: boolean;
}

export interface CompleteTaskResult {
  task: TaskRecord;
  unlockedTaskIds: string[];
}

export interface ListTasksFilter {
  status?: TaskStatus;
  complexity?: TaskComplexity;
  clusterSlug?: string;
  assignee?: string;
}

export type WorkspaceRole = "admin" | "agent" | "viewer";

export interface WorkspaceTokenRecord {
  id: string;
  workspaceId: string;
  name: string;
  tokenPrefix: string;
  role: WorkspaceRole;
  createdBy: string;
  expiresAt: Date | null;
  revokedAt: Date | null;
  lastUsedAt: Date | null;
  createdAt: Date;
}

export interface CreateWorkspaceTokenInput {
  workspaceId: string;
  name: string;
  tokenPrefix: string;
  tokenHash: string;
  role: WorkspaceRole;
  createdBy: string;
  expiresAt?: Date | null;
}

export interface HivemarkRepository {
  readonly dialect: "sqlite" | "postgres" | "d1";

  close(): Promise<void>;

  ensureWorkspace(input: {
    slug: string;
    name: string;
    vaultPath: string;
    clerkOrgId?: string | null;
  }): Promise<WorkspaceRecord>;

  getWorkspaceBySlug(slug: string): Promise<WorkspaceRecord | null>;

  upsertNode(input: UpsertNodeInput): Promise<NodeRecord>;
  getNodeBySlug(workspaceId: string, slug: string): Promise<NodeRecord | null>;
  getNodeByRelPath(workspaceId: string, relPath: string): Promise<NodeRecord | null>;
  listNodes(workspaceId: string): Promise<NodeRecord[]>;
  deleteNodeByRelPath(workspaceId: string, relPath: string): Promise<void>;

  replaceNodeEdges(input: SyncNodeEdgesInput): Promise<EdgeRecord[]>;
  listEdges(workspaceId: string): Promise<EdgeRecord[]>;
  getSubgraph(
    workspaceId: string,
    rootSlug: string,
    depth?: 1 | 2,
    maxNodes?: number
  ): Promise<SubgraphResult>;

  nextTaskId(workspaceId: string): Promise<string>;
  createTask(input: CreateTaskInput): Promise<TaskRecord>;
  upsertTaskFromMarkdown(input: UpsertTaskFromMarkdownInput): Promise<TaskRecord>;
  getTask(workspaceId: string, taskId: string): Promise<TaskRecord | null>;
  listTasks(workspaceId: string, filter?: ListTasksFilter): Promise<TaskRecord[]>;
  getTaskDependencies(workspaceId: string, taskId: string): Promise<string[]>;

  claimNextTask(input: ClaimNextTaskInput): Promise<TaskRecord | null>;
  updateTaskResolvedModel(
    workspaceId: string,
    taskId: string,
    resolvedModel: string | null
  ): Promise<void>;
  handoffTask(input: HandoffTaskInput): Promise<TaskRecord>;
  completeTask(input: CompleteTaskInput): Promise<CompleteTaskResult>;
  releaseLock(
    workspaceId: string,
    taskId: string,
    actorId: string,
    expectedVersion?: number
  ): Promise<TaskRecord>;
  /**
   * Extends the lease of a claimed/in_progress task held by `agentId`.
   * Throws if the task is missing, not held by the agent, or already expired.
   */
  renewLease(input: {
    workspaceId: string;
    taskId: string;
    agentId: string;
    leaseTtlMinutes: number;
  }): Promise<TaskRecord>;
  reapExpiredLocks(workspaceId: string, now?: Date): Promise<string[]>;

  appendLog(input: AppendLogInput): Promise<AgentLogRecord>;

  savePullRequestSnapshot(workspaceId: string, linkId: string, snapshot: TaskPullRequestSnapshot): Promise<void>;
  listLatestTaskLogs(workspaceId: string, taskIds: string[], actions: string[]): Promise<AgentLogRecord[]>;
  listLogs(workspaceId: string, options?: ListLogsOptions): Promise<AgentLogRecord[]>;

  upsertModelCatalog(models: Omit<ModelCatalogRecord, "syncedAt">[]): Promise<void>;
  listModelCatalog(): Promise<ModelCatalogRecord[]>;

  createWorkspaceToken(
    input: CreateWorkspaceTokenInput
  ): Promise<WorkspaceTokenRecord>;
  verifyWorkspaceTokenHash(
    tokenHash: string,
    now?: Date
  ): Promise<{ token: WorkspaceTokenRecord; workspaceId: string } | null>;
  listWorkspaceTokens(workspaceId: string): Promise<WorkspaceTokenRecord[]>;
  revokeWorkspaceToken(workspaceId: string, tokenId: string): Promise<boolean>;
}

/**
 * Shared guard for `renewLease`: the task must be claimed/in_progress, held by
 * `agentId`, and its lease must not have expired yet.
 */
export function assertRenewableLease(
  task: TaskRecord,
  agentId: string,
  nowMs: number
): void {
  if (task.status !== "claimed" && task.status !== "in_progress") {
    throw new Error(
      `Cannot renew lease: ${task.id} is '${task.status}', not claimed or in_progress`
    );
  }
  if (task.assignee !== agentId) {
    throw new Error(
      `Cannot renew lease: ${task.id} is held by '${task.assignee ?? "nobody"}', not '${agentId}'`
    );
  }
  if (task.leaseExpiresAt && task.leaseExpiresAt.getTime() <= nowMs) {
    throw new Error(`Cannot renew lease: lease on ${task.id} already expired`);
  }
}

export function assertCurrentTaskLease(
  task: TaskRecord,
  agentId: string,
  claimedAt: Date,
  nowMs: number
): void {
  assertRenewableLease(task, agentId, nowMs);
  if (task.claimedAt?.getTime() !== claimedAt.getTime()) {
    throw new Error(`Task ${task.id} was reclaimed. Use claimed_at from your current claim.`);
  }
}
