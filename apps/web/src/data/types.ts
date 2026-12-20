export type TaskStatus =
  | "backlog"
  | "ready"
  | "claimed"
  | "in_progress"
  | "review"
  | "done";

export type TaskComplexity = "low" | "medium" | "high";

export type NodeType = "task" | "knowledge" | "cluster" | "log" | "phantom";

export interface EvidencePayload {
  git_commit?: {
    commitSha: string;
    subject?: string;
    author?: string;
    timestamp?: string;
    filesChanged?: number;
  };
  test_output?: {
    command: string;
    exitCode: number;
    summary: string;
    passedCount?: number;
  };
  notes?: string;
  verifiedAt?: string;
}

export interface TaskItem {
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
  claimedAt: string | null;
  leaseExpiresAt: string | null;
  recovery?: { checkpointId: string | null; leaseExpired: boolean };
  evidenceRequired: ("git_commit" | "test_output")[];
  evidence: EvidencePayload | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface GraphNodeItem {
  id: string;
  workspaceId: string;
  slug: string;
  relPath: string;
  nodeType: NodeType;
  title: string;
  contentHash: string;
  wordCount: number;
}

export interface GraphEdgeItem {
  id: string;
  sourceNodeId: string;
  targetNodeId: string;
  edgeType: "wikilink" | "cluster" | "depends_on" | "related_doc";
  contextSnippet: string | null;
}

export interface AgentLogItem {
  id: string;
  taskId: string | null;
  agentId: string;
  model: string | null;
  action: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface ModelItem {
  modelId: string;
  provider: string;
  displayName: string;
  inputPricePerM: number;
  outputPricePerM: number;
  tier: TaskComplexity;
  contextWindow: number;
}

export type WorkspaceRole = "admin" | "agent" | "viewer";

export interface AuthSessionInfo {
  authenticated: boolean;
  authMode: "local" | "token" | "clerk" | "cloudflare_access";
  role: WorkspaceRole | null;
  subject: string | null;
}

export interface WorkspaceTokenItem {
  id: string;
  workspaceId: string;
  name: string;
  tokenPrefix: string;
  role: WorkspaceRole;
  createdBy: string;
  expiresAt: string | null;
  revokedAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
}

export interface HealthInfo {
  status: string;
  dialect: "sqlite" | "postgres" | "d1";
  authMode: "local" | "token" | "clerk" | "cloudflare_access";
  workspace?: {
    id: string;
    slug: string;
    name: string;
  };
  wsClients?: number;
}

export interface UpdateInfo {
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  releaseUrl: string | null;
  checkedAt: string;
  source: "npm" | "github" | "offline";
  updateCommand: string;
}

export interface VaultTreeEntry {
  name: string;
  relPath: string;
  kind: "folder" | "file";
  nodeType?: string;
  children?: VaultTreeEntry[];
}

export interface VaultSearchMatch {
  line: number;
  text: string;
}

export interface VaultSearchResult {
  relPath: string;
  slug: string;
  title: string;
  nodeType: string;
  matches: VaultSearchMatch[];
}

export interface VaultRenameResult {
  fromRelPath: string;
  toRelPath: string;
  oldSlug: string;
  newSlug: string;
  updatedFiles: string[];
}

export interface VaultAssetResult {
  relPath: string;
  url: string;
  mimeType: string;
  sizeBytes: number;
}

export interface CreateTaskPayload {
  title: string;
  objective: string;
  complexity: TaskComplexity;
  cluster: string | null;
  dependsOn: string[];
  relatedDocs: string[];
  evidenceRequired: ("git_commit" | "test_output")[];
  /** Repo paths/globs this task will modify; locked while the task is claimed. */
  scope?: string[];
}

export interface RemoteCommitVerification {
  status: "verified" | "branch_missing" | "access_required" | "commit_not_on_branch"
    | "repository_unconfigured" | "checkpoint_incomplete" | "unavailable";
  repository?: string;
  branch?: string;
  commitSha?: string;
  headSha?: string;
  checkedAt?: string;
  checkedBy?: string;
}

export interface TaskCheckpoint {
  id: string;
  agentId: string;
  createdAt: string;
  stage: "reading" | "editing" | "testing" | "review" | "blocked";
  summary: string;
  next_step: string;
  context?: { decisions?: string[]; references?: string[]; blocker?: string };
  tests?: Array<{ command: string; exit_code: number; summary?: string; ran_at?: string }>;
  git?: { branch?: string; base_sha?: string; commit_sha?: string; published_branch?: string; dirty?: boolean; observed_at?: string; changed_files?: string[] };
  remoteVerification?: RemoteCommitVerification & { checkedAt: string; checkedBy: string };
}

export interface TaskGitActivity {
  source: "local" | "reported";
  branch?: string;
  baseSha?: string;
  headSha?: string;
  dirty?: boolean;
  files: string[];
  commits: Array<{ sha: string; subject: string; authoredAt?: string }>;
  truncated?: boolean;
}

export interface TaskGitDiff {
  patch: string | null;
  truncated: boolean;
}

export interface TaskPullRequestReview {
  url: string;
  status: "draft" | "open" | "closed" | "merged" | "unavailable";
  ci?: "failed" | "pending" | "passed" | "none" | "unknown";
  review?: "needed" | "changes_requested" | "approval_recorded" | "unknown";
  checkedAt?: string;
  stale?: boolean;
}

export interface TaskPullRequest {
  id: string;
  url: string;
  agentId: string;
  createdAt: string;
  snapshot?: Omit<TaskPullRequestReview, "url">;
}

export interface TaskActivityEvent {
  id: string;
  action: string;
  agentId: string;
  createdAt: string;
  pullRequest?: { url: string; snapshot: Omit<TaskPullRequestReview, "url"> & { checkedAt: string; headSha?: string; mergeSha?: string }; previous?: Omit<TaskPullRequestReview, "url"> & { checkedAt: string; headSha?: string; mergeSha?: string } };
  githubEvent?: { event: string; action?: string; repository: string; details: { status?: string; conclusion?: string; review?: string; headSha?: string; mergeSha?: string } };
}

interface GitHubFile {
  path: string;
  status: string;
}

export interface TaskPullRequestDetails {
  title: string;
  status: "draft" | "open" | "closed" | "merged";
  base: string;
  headSha: string;
  mergeSha?: string;
  mergedAt?: string;
  checks: Array<{ name: string; result: string }>;
  checksIncomplete: boolean;
  files: GitHubFile[];
  filesIncomplete: boolean;
  mergeFiles?: GitHubFile[];
  mergeFilesIncomplete: boolean;
}

export interface TaskDetails {
  dependencies: string[];
  markdown: string | null;
  scope: string[];
  checkpoints: TaskCheckpoint[];
  pullRequests?: TaskPullRequest[];
  events?: TaskActivityEvent[];
  git?: TaskGitActivity;
}

export interface CompleteTaskPayload {
  agentId: string;
  evidence: {
    git_commit: { commitSha: string };
    test_output: {
      command: string;
      exitCode: number;
      summary: string;
      passedCount?: number;
    };
  };
}
