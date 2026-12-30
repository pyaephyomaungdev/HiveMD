import { randomBytes } from "node:crypto";
import {
  access,
  mkdir,
  readdir,
  readFile,
  rename,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import {
  BUNDLED_MODEL_CATALOG,
  CircularDependencyError,
  EvidenceGateError,
  VaultPathError,
  githubRepositoryName,
  assertTaskEvidenceValid,
  assertWithinVault,
  classifyModelTier,
  detectDependencyCycle,
  detectImageMagicMime,
  extractTaskFrontmatterEdges,
  formatEvidenceMarkdown,
  inferNodeType,
  loadHivemdConfig,
  normalizeRepositoryName,
  normalizeSlug,
  findOutOfScopeFiles,
  listCommitFiles,
  normalizeTaskScope,
  parseTaskScope,
  ensureTaskWorktree,
  removeTaskWorktree,
  parseMarkdownDocument,
  parseTaskDocument,
  resolveAllowedComplexitiesForModel,
  resolveModelForTask,
  serializeMarkdownDocument,
  syncModelCatalog,
  toVaultRelPath,
  upsertMarkdownSection,
  writeVaultFileAtomic,
  type CatalogModelEntry,
  type EvidenceRequirement,
  type FetchLike,
  type HivemdConfig,
  type ReportProgressInput,
  type ResumeTaskInput,
  type LinkTaskPullRequestInput,
  type TaskCheckpoint,
  fetchTaskPullRequest,
  verifyGitHubCheckpoint,
  type RemoveTaskWorktreeResult,
  type ResolveModelForTaskResult,
  type TaskWorktreeInfo,
  type SubgraphEdge,
  type SubgraphNode,
  type TaskComplexity,
} from "@hivemd/core";
import {
  claimNextTaskWithScopeGuard,
  assertCurrentTaskLease,
  createHivemdDb,
  describeScopeConflicts,
  getResumeCheckpoint,
  findTaskCheckpoint,
  listTaskCheckpoints,
  withTaskRecovery,
  findTaskPullRequest,
  getTaskPullRequestSnapshot,
  linkTaskPullRequest,
  listTaskPullRequests,
  listTaskReviews,
  listTaskActivityEvents,
  recordTaskProgress,
  recordRemoteCommitVerification,
  reportedTaskGit,
  type HivemdRepository,
  type ScopeConflict,
  type ListTasksFilter,
  type TaskRecord,
  type WorkspaceRecord,
} from "@hivemd/db";
import { VaultSyncService, isIgnoredVaultPath } from "./vault-sync.js";
import {
  RepositoryBindingError,
  clearGitLocationEnv,
  matchesTaskRepository,
  readCheckoutHead,
  resolveRepositoryBinding,
  taskRepositoryRecord,
  type RepositoryBinding,
} from "./repo-binding.js";
import { inspectTaskBranch, isGitAncestor, readGitCommit, readTaskGitActivity } from "./task-git.js";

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

export interface HivemdServiceOptions {
  vaultPath: string;
  /** Repository chosen by the operator (`--repo`, HIVEMD_REPO_ROOT). */
  repoRoot?: string;
  /**
   * Hosted servers have no checkout: agents work on their own machines and
   * submit pull requests. Local servers leave this off, so an agent cannot
   * take a task whose commit could never be verified.
   */
  allowClaimsWithoutRepository?: boolean;
  /** Overrides ~/.hivemd/repositories.json. */
  repositoryRegistryPath?: string;
  databaseUrl?: string;
  workspaceSlug?: string;
  workspaceName?: string;
  defaultAgentId?: string;
  skipRemoteModelSync?: boolean;
  fetchImpl?: FetchLike;
  onSynced?: (relPath: string) => void;
  onDeleted?: (relPath: string) => void;
  onError?: (err: Error, relPath?: string) => void;
}

export interface ClaimNextTaskOutput {
  claimed: boolean;
  reason?: string;
  task?: TaskRecord;
  relPath?: string;
  /** The repository this task was claimed in. */
  repository?: { name?: string; root: string };
  modelRouting?: ResolveModelForTaskResult;
  /** Path scope this task holds while claimed (empty = unrestricted). */
  scope?: string[];
  /** Ready tasks skipped because another agent holds overlapping paths. */
  scopeConflicts?: ScopeConflict[];
  /** Isolated git worktree to work in, when worktrees are enabled. */
  worktree?: TaskWorktreeInfo;
  worktreeError?: string;
  checkpoint?: TaskCheckpoint;
}

const REPOSITORY_ACTION = "task.repository_selected";

export interface GraphContextDocument {
  nodeId: string;
  slug: string;
  relPath: string;
  nodeType: string;
  title: string;
  depth: number;
  content: string;
  truncated: boolean;
}

export interface GetGraphContextOutput {
  taskId: string;
  depth: 1 | 2;
  rootNodeId: string;
  nodes: SubgraphNode[];
  edges: SubgraphEdge[];
  documents: GraphContextDocument[];
}

export interface CreateTaskOutput {
  task: TaskRecord;
  relPath: string;
}

export interface HandoffTaskOutput {
  task: TaskRecord;
  relPath: string;
}

export interface CompleteTaskOutput {
  task: TaskRecord;
  unlockedTaskIds: string[];
  relPath: string;
  /** Present when the task had a worktree: whether it was cleaned up. */
  worktree?: RemoveTaskWorktreeResult;
  /** Files in the evidence commit that fall outside the task's scope (warning only). */
  outOfScopeFiles?: string[];
}

function normalizeTaskIdRef(raw: string): string {
  const stripped = raw
    .trim()
    .replace(/^\[\[/, "")
    .replace(/\]\]$/, "")
    .split("|")[0]!
    .split("#")[0]!
    .trim();
  const base = path.posix.basename(stripped.replace(/\\/g, "/"));
  return base.replace(/\.md$/i, "").toUpperCase();
}

function formatWikilink(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("[[") && trimmed.endsWith("]]")) {
    return trimmed;
  }
  const clean = trimmed.replace(/\.md$/i, "");
  return `[[${clean}]]`;
}

export class HivemdService {
  readonly vaultPath: string;
  /** Folder for project-level IDE configs. Git work uses `repositoryBinding()`. */
  readonly projectRoot: string;
  readonly defaultAgentId: string;
  private readonly options: HivemdServiceOptions;

  private repo!: HivemdRepository;
  private workspace!: WorkspaceRecord;
  private config!: HivemdConfig;
  private syncService!: VaultSyncService;
  private catalog: CatalogModelEntry[] = [...BUNDLED_MODEL_CATALOG];
  private initialized = false;
  private readonly changeListeners = new Set<
    (event: { type: string; relPath?: string }) => void
  >();

  subscribe(
    listener: (event: { type: string; relPath?: string }) => void
  ): () => void {
    this.changeListeners.add(listener);
    return () => {
      this.changeListeners.delete(listener);
    };
  }

  private emitChange(type: string, relPath?: string): void {
    for (const listener of this.changeListeners) {
      try {
        listener({ type, relPath });
      } catch {
        // Ignore subscriber errors
      }
    }
  }

  constructor(options: HivemdServiceOptions) {
    this.options = options;
    this.vaultPath = path.resolve(options.vaultPath);
    this.projectRoot = path.resolve(options.repoRoot ?? options.vaultPath);
    this.defaultAgentId = options.defaultAgentId ?? "antigravity";
  }

  private ensureInitialized(): void {
    if (!this.initialized) {
      throw new Error("HivemdService is not initialized. Call initialize() first.");
    }
  }

  getRepository(): HivemdRepository {
    this.ensureInitialized();
    return this.repo;
  }

  getWorkspace(): WorkspaceRecord {
    this.ensureInitialized();
    return this.workspace;
  }

  getConfig(): HivemdConfig {
    this.ensureInitialized();
    return this.config;
  }

  getCatalog(): readonly CatalogModelEntry[] {
    this.ensureInitialized();
    return this.catalog;
  }

  async initialize(): Promise<void> {
    if (this.initialized) return;
    clearGitLocationEnv();

    await mkdir(this.vaultPath, { recursive: true });
    const canonicalVault = await assertWithinVault(this.vaultPath, ".");

    this.config = await loadHivemdConfig(canonicalVault);
    this.repo = await createHivemdDb({
      databaseUrl: this.options.databaseUrl,
      vaultPath: canonicalVault,
    });

    const slug = this.options.workspaceSlug ?? "local";
    const name =
      this.options.workspaceName ?? path.basename(canonicalVault) ?? "Local Vault";

    this.workspace = await this.repo.ensureWorkspace({
      slug,
      name,
      vaultPath: canonicalVault,
    });

    this.syncService = new VaultSyncService({
      vaultPath: canonicalVault,
      workspaceId: this.workspace.id,
      repo: this.repo,
      onSynced: (relPath) => {
        this.options.onSynced?.(relPath);
        this.emitChange("sync", relPath);
      },
      onDeleted: (relPath) => {
        this.options.onDeleted?.(relPath);
        this.emitChange("delete", relPath);
      },
      onError: this.options.onError,
    });

    await this.syncService.syncAll();

    const thresholds = {
      lowMaxInputPerM: this.config.model_tiers.low_max_input_per_m,
      mediumMaxInputPerM: this.config.model_tiers.medium_max_input_per_m,
    };

    if (this.options.skipRemoteModelSync) {
      this.catalog = BUNDLED_MODEL_CATALOG.map((m) => ({
        ...m,
        tier: classifyModelTier(m.inputPricePerM, thresholds),
      }));
    } else {
      const synced = await syncModelCatalog({
        vaultRoot: canonicalVault,
        thresholds,
        fetchImpl: this.options.fetchImpl,
      });
      this.catalog = synced.models;
    }

    await this.repo.upsertModelCatalog(this.catalog);
    this.initialized = true;
  }

  /**
   * Resolved for every operation, so `hivemd bind` takes effect in servers that
   * are already running. Use one result for the whole operation.
   */
  async repositoryBinding(): Promise<RepositoryBinding> {
    this.ensureInitialized();
    return resolveRepositoryBinding({
      vaultPath: this.vaultPath,
      explicitRoot: this.options.repoRoot,
      declared: this.config.repository,
      registryPath: this.options.repositoryRegistryPath,
    });
  }

  /** Task IDs that were last claimed in a different repository than `binding`. */
  private async tasksOfOtherRepositories(binding: RepositoryBinding, taskIds: string[]): Promise<Set<string>> {
    const others = new Set<string>();
    // The vault's own setting is newer and stronger than an old claim.
    if (binding.status !== "bound" || binding.vaultOwned) return others;
    for (let offset = 0; offset < taskIds.length; offset += 80) {
      const logs = await this.repo.listLatestTaskLogs(
        this.workspace.id, taskIds.slice(offset, offset + 80), [REPOSITORY_ACTION]
      );
      for (const log of logs) {
        if (log.taskId && !matchesTaskRepository(binding, log.payload)) others.add(log.taskId);
      }
    }
    return others;
  }

  /** Stops before any write when this server was started for the wrong repository. */
  private async assertTaskRepository(taskId: string, binding: RepositoryBinding): Promise<void> {
    if (binding.status === "refused") throw new RepositoryBindingError(binding.reason);
    if ((await this.tasksOfOtherRepositories(binding, [taskId])).has(taskId)) {
      throw new RepositoryBindingError(
        `${taskId} was claimed in a different repository. Start HiveMD with --repo set to that repository.`
      );
    }
  }

  async startWatching(): Promise<void> {
    this.ensureInitialized();
    await this.syncService.startWatching();
  }

  async close(): Promise<void> {
    if (!this.initialized) return;
    await this.syncService.stop();
    await this.repo.close();
    this.initialized = false;
  }

  private async updateTaskMarkdownFile(
    task: TaskRecord,
    bodyMutator?: (body: string) => string
  ): Promise<string> {
    const node = await this.repo.getNodeBySlug(
      this.workspace.id,
      task.id.toLowerCase()
    );
    const relPath = node?.relPath ?? `tasks/${task.id}.md`;
    const absPath = await assertWithinVault(this.vaultPath, relPath);
    const raw = await readFile(absPath, "utf8");
    const parsed = parseTaskDocument(raw, relPath);

    const nextFrontmatter: Record<string, unknown> = {
      ...parsed.task,
      ...parsed.extraFrontmatter,
      status: task.status,
      complexity: task.complexity,
      assignee: task.assignee,
      resolved_model: task.resolvedModel,
    };

    const nextBody = bodyMutator ? bodyMutator(parsed.body) : parsed.body;
    const serialized = serializeMarkdownDocument(nextFrontmatter, nextBody);
    const { contentHash } = await writeVaultFileAtomic(
      this.vaultPath,
      relPath,
      serialized
    );
    const fileStat = await stat(absPath);

    await this.repo.upsertNode({
      workspaceId: this.workspace.id,
      slug: parsed.slug,
      relPath,
      nodeType: "task",
      title: task.title,
      contentHash,
      frontmatter: nextFrontmatter,
      wordCount: parsed.wordCount,
      mtimeMs: Math.round(fileStat.mtimeMs),
    });

    return relPath;
  }

  async claimNextTask(input: {
    agentId?: string;
    currentModel: string;
    skills?: string[];
    clusterSlug?: string;
    taskId?: string;
    /** Override `use_worktrees` from .hivemark config for this claim. */
    worktree?: boolean;
    worktreeBaseRef?: string;
  }): Promise<ClaimNextTaskOutput> {
    this.ensureInitialized();

    const agentId = input.agentId?.trim() || this.defaultAgentId;
    const useWorktree = input.worktree ?? this.config.use_worktrees;
    const allowedComplexities = resolveAllowedComplexitiesForModel(
      input.currentModel,
      this.catalog
    );

    const requestedId = input.taskId?.trim().toUpperCase();
    const binding = await this.repositoryBinding();
    if (binding.status === "refused" || (binding.status === "unbound" && useWorktree)) {
      throw new RepositoryBindingError(binding.reason);
    }
    // Include held tasks: claiming can first return expired ones to Ready.
    const candidates = (await this.repo.listTasks(this.workspace.id)).filter((task) =>
      ["ready", "claimed", "in_progress"].includes(task.status) && (!requestedId || task.id === requestedId)
    );
    const otherRepository = await this.tasksOfOtherRepositories(binding, candidates.map((task) => task.id));
    const unverifiable = binding.status === "unbound" && !this.options.allowClaimsWithoutRepository
      ? candidates.filter((task) => task.evidenceRequired.includes("git_commit")).map((task) => task.id)
      : [];
    if (requestedId) await this.assertTaskRepository(requestedId, binding);

    const guarded = await claimNextTaskWithScopeGuard(this.repo, {
      excludeTaskIds: [...otherRepository, ...unverifiable],
      workspaceId: this.workspace.id,
      agentId,
      taskId: input.taskId,
      resolvedModel: input.currentModel,
      preserveResolvedModel: useWorktree,
      allowedComplexities,
      leaseTtlMinutes: this.config.lease_ttl_minutes,
      clusterSlug: input.clusterSlug
        ? normalizeSlug(input.clusterSlug)
        : undefined,
    });
    const claimed = guarded.task;
    const scopeConflicts =
      guarded.conflicts.length > 0 ? guarded.conflicts : undefined;

    if (!claimed) {
      if (binding.status === "unbound" && unverifiable.length > 0) {
        throw new RepositoryBindingError(
          `${unverifiable.length === 1 ? `${unverifiable[0]} needs` : `${unverifiable.length} tasks need`} a Git commit as evidence. ${binding.reason}`
        );
      }
      return {
        claimed: false,
        reason: scopeConflicts
          ? `No claimable task: path scopes are held by other agents (${describeScopeConflicts(scopeConflicts)})`
          : `No ready tasks matching complexities [${allowedComplexities.join(", ")}]${
              otherRepository.size > 0 ? ` (${otherRepository.size} skipped: claimed earlier in a different repository)` : ""
            }`,
        scopeConflicts,
      };
    }

    let worktree: TaskWorktreeInfo | undefined;
    if (binding.status === "bound") {
      try {
        const record = taskRepositoryRecord(binding);
        await this.repo.appendLog({
          workspaceId: this.workspace.id,
          taskId: claimed.id,
          agentId,
          action: REPOSITORY_ACTION,
          payload: { ...record },
        });
      } catch (error) {
        await this.repo.releaseLock(this.workspace.id, claimed.id, agentId, claimed.version);
        throw error;
      }
    }
    if (useWorktree && binding.status === "bound") {
      try {
        const existingBranch = await inspectTaskBranch(binding.root, claimed.id);
        worktree = await ensureTaskWorktree({
          repoRoot: binding.root,
          taskId: claimed.id,
          baseRef: input.worktreeBaseRef ??
            (binding.checkout === binding.root ? undefined : await readCheckoutHead(binding.checkout)),
        });
        if (!existingBranch) {
          const checkout = await inspectTaskBranch(binding.root, claimed.id);
          await this.repo.appendLog({
            workspaceId: this.workspace.id,
            taskId: claimed.id,
            agentId,
            action: "task.worktree_started",
            payload: { branch: worktree.branch, baseSha: checkout?.headSha ?? null },
          });
        }
      } catch (error) {
        const worktreeError = error instanceof Error ? error.message : String(error);
        await this.repo.releaseLock(this.workspace.id, claimed.id, agentId, claimed.version);
        return {
          claimed: false,
          reason: `Could not create a worktree for ${claimed.id}: ${worktreeError}`,
          worktreeError,
          scopeConflicts,
        };
      }
    }

    const routing = resolveModelForTask({
      currentModel: input.currentModel,
      taskComplexity: claimed.complexity,
      preferredModel: claimed.preferredModel,
      catalog: this.catalog,
    });

    if (routing.resolvedModel !== claimed.resolvedModel) {
      await this.repo.updateTaskResolvedModel(
        this.workspace.id,
        claimed.id,
        routing.resolvedModel
      );
    }

    const finalTask: TaskRecord = {
      ...claimed,
      resolvedModel: routing.resolvedModel,
    };

    const relPath = await this.updateTaskMarkdownFile(finalTask);
    const [checkpoint] = await listTaskCheckpoints(this.repo, this.workspace.id, claimed.id, 1);

    return {
      claimed: true,
      task: finalTask,
      relPath,
      ...(binding.status === "bound"
        ? { repository: { ...(binding.repository ? { name: binding.repository } : {}), root: binding.root } }
        : {}),
      modelRouting: routing,
      scope: guarded.scope,
      ...(scopeConflicts ? { scopeConflicts } : {}),
      ...(worktree ? { worktree } : {}),
      ...(checkpoint ? { checkpoint } : {}),
    };
  }

  async getTaskActivity(task: TaskRecord, includeDiff = false) {
    const [checkpoints, local, pullRequests, events] = await Promise.all([
      listTaskCheckpoints(this.repo, this.workspace.id, task.id),
      this.readLocalTaskGit(task, includeDiff),
      listTaskPullRequests(this.repo, this.workspace.id, task.id),
      listTaskActivityEvents(this.repo, this.workspace.id, task.id),
    ]);
    return { checkpoints, pullRequests, events, git: local?.git ?? reportedTaskGit(checkpoints), diff: local?.diff };
  }

  private async readLocalTaskGit(task: TaskRecord, includeDiff = false, selected?: RepositoryBinding) {
    const binding = selected ?? await this.repositoryBinding();
    if (binding.status !== "bound") return undefined;
    if ((await this.tasksOfOtherRepositories(binding, [task.id])).size > 0) return undefined;
    const [worktreeStart] = await this.repo.listLogs(this.workspace.id, {
      taskId: task.id,
      action: "task.worktree_started",
      limit: 1,
    });
    const baseSha = worktreeStart?.payload.baseSha;
    return readTaskGitActivity({
      repoRoot: binding.root,
      taskId: task.id,
      baseSha: typeof baseSha === "string" ? baseSha : undefined,
      evidenceSha: task.evidence?.git_commit?.commitSha,
      includeDiff,
    });
  }

  private get githubAccess() {
    return { repository: process.env.HIVEMD_GITHUB_REPOSITORY, token: process.env.HIVEMD_GITHUB_TOKEN };
  }

  async linkPullRequest(input: LinkTaskPullRequestInput) {
    this.ensureInitialized();
    return linkTaskPullRequest(
      this.repo, this.workspace.id, this.defaultAgentId, input, this.githubAccess,
      (handoff) => this.handoffTask(handoff)
    );
  }

  async listTaskReviews(taskIds: string[]) {
    this.ensureInitialized();
    return listTaskReviews(this.repo, this.workspace.id, taskIds, this.githubAccess);
  }

  async getPullRequestSnapshot(taskId: string, linkId: string, force = false) {
    this.ensureInitialized();
    return getTaskPullRequestSnapshot(this.repo, this.workspace.id, taskId, linkId, this.githubAccess, force);
  }

  async getPullRequestDetails(taskId: string, id: string) {
    this.ensureInitialized();
    const link = await findTaskPullRequest(this.repo, this.workspace.id, taskId, id);
    if (!link) return null;
    return fetchTaskPullRequest(link.url, this.githubAccess);
  }

  async reportProgress(input: ReportProgressInput): Promise<TaskCheckpoint> {
    this.ensureInitialized();
    const task = await this.repo.getTask(this.workspace.id, input.task_id);
    if (!task) throw new Error(`Task not found: ${input.task_id}`);
    assertCurrentTaskLease(task, input.agent_id ?? this.defaultAgentId, new Date(input.claimed_at), Date.now());
    const binding = await this.repositoryBinding();
    await this.assertTaskRepository(task.id, binding);
    const git = (await this.readLocalTaskGit(task, false, binding))?.git;
    if (!git?.branch) return recordTaskProgress(this.repo, this.workspace.id, this.defaultAgentId, input);
    const publishedBranch = git.headSha?.toLowerCase() === input.git?.commit_sha?.toLowerCase()
      ? input.git?.published_branch
      : undefined;
    return recordTaskProgress(this.repo, this.workspace.id, this.defaultAgentId, {
      ...input,
      git: {
        branch: git.branch,
        ...(git.baseSha && { base_sha: git.baseSha }),
        ...(git.headSha && { commit_sha: git.headSha }),
        ...(publishedBranch && { published_branch: publishedBranch }),
        ...(git.dirty !== undefined && { dirty: git.dirty }),
        observed_at: new Date().toISOString(),
        changed_files: git.files,
      },
    });
  }

  async verifyRemoteCommit(taskId: string, checkpointId: string, save = false, actor = "dashboard") {
    this.ensureInitialized();
    const task = await this.repo.getTask(this.workspace.id, taskId);
    if (!task) return null;
    const checkpoint = await findTaskCheckpoint(this.repo, this.workspace.id, task.id, checkpointId);
    if (!checkpoint) return null;
    const access = this.githubAccess;
    const configured = access.repository?.trim();
    let repository = configured;
    if (!repository) {
      const binding = await this.repositoryBinding();
      await this.assertTaskRepository(task.id, binding);
      const name = (binding.status === "bound" ? binding.repository : undefined) ??
        normalizeRepositoryName(this.config.repository);
      repository = name?.startsWith("github.com/") ? githubRepositoryName(name.slice("github.com/".length)) : undefined;
    }
    const result = await verifyGitHubCheckpoint(checkpoint.git, { repository, token: configured ? access.token : undefined });
    return save ? recordRemoteCommitVerification(this.repo, this.workspace.id, task.id, checkpoint.id, result, actor) : result;
  }

  async resumeTask(input: ResumeTaskInput) {
    this.ensureInitialized();
    const task = await this.repo.getTask(this.workspace.id, input.task_id);
    if (!task) throw new Error(`Task not found: ${input.task_id}`);
    const checkpoint = await getResumeCheckpoint(this.repo, this.workspace.id, task.id, input.checkpoint_id);
    const binding = await this.repositoryBinding();
    await this.assertTaskRepository(task.id, binding);
    if (binding.status !== "bound" && checkpoint.git?.commit_sha) {
      return { claimed: false, checkpoint, reason: binding.reason };
    }
    const root = binding.status === "bound" ? binding.root : undefined;
    const checkout = root ? await inspectTaskBranch(root, task.id) : undefined;
    if (checkout?.worktree && !input.previous_agent_stopped) {
      return { claimed: false, checkpoint, reason: "Stop the previous agent before reusing its worktree, then retry with previous_agent_stopped=true." };
    }
    if (checkpoint.git?.dirty && !checkout?.worktree) {
      return { claimed: false, checkpoint, reason: "This checkpoint includes uncommitted changes. Resume on the machine with the original worktree or save those changes in a commit first." };
    }
    const savedSha = checkpoint.git?.commit_sha;
    const baseRef = savedSha && root ? await readGitCommit(root, savedSha) : undefined;
    if (savedSha && !baseRef) {
      return { claimed: false, checkpoint, reason: `Fetch the task branch containing checkpoint commit ${savedSha} and retry.` };
    }
    if (root && baseRef && checkout && !await isGitAncestor(root, baseRef, checkout.headSha)) {
      return { claimed: false, checkpoint, reason: "The task branch no longer contains the selected checkpoint. Inspect its Git history before resuming." };
    }
    const result = await this.claimNextTask({
      taskId: task.id,
      agentId: input.agent_id,
      currentModel: input.current_model ?? "auto",
      worktree: checkout || baseRef ? true : undefined,
      worktreeBaseRef: baseRef,
    });
    return { ...result, checkpoint };
  }

  async getGraphContext(input: {
    taskId: string;
    depth?: 1 | 2;
    maxNodes?: number;
    maxChars?: number;
  }): Promise<GetGraphContextOutput> {
    this.ensureInitialized();

    const depth = input.depth ?? 1;
    const maxNodes = input.maxNodes ?? 25;
    const maxChars = input.maxChars ?? 24000;
    const rootSlug = normalizeSlug(input.taskId);

    const subgraph = await this.repo.getSubgraph(
      this.workspace.id,
      rootSlug,
      depth,
      maxNodes
    );

    const typePriority: Record<string, number> = {
      task: 0,
      cluster: 1,
      knowledge: 2,
      log: 3,
      phantom: 4,
    };

    const sortedNodes = [...subgraph.nodes].sort((a, b) => {
      if (a.depth !== b.depth) return a.depth - b.depth;
      return (typePriority[a.nodeType] ?? 9) - (typePriority[b.nodeType] ?? 9);
    });

    const documents: GraphContextDocument[] = [];
    let usedChars = 0;

    for (const node of sortedNodes) {
      if (node.nodeType === "phantom") continue;
      if (usedChars >= maxChars) break;

      try {
        const absPath = await assertWithinVault(this.vaultPath, node.relPath);
        const raw = await readFile(absPath, "utf8");
        const remaining = maxChars - usedChars;
        const truncated = raw.length > remaining;
        const content = truncated ? `${raw.slice(0, remaining)}\n...[truncated]` : raw;
        usedChars += content.length;

        documents.push({
          nodeId: node.id,
          slug: node.slug,
          relPath: node.relPath,
          nodeType: node.nodeType,
          title: node.title,
          depth: node.depth,
          content,
          truncated,
        });
      } catch {
        // Skip unreadable or missing file on disk
      }
    }

    return {
      taskId: input.taskId.toUpperCase(),
      depth,
      rootNodeId: subgraph.rootNodeId,
      nodes: subgraph.nodes,
      edges: subgraph.edges,
      documents,
    };
  }

  async createTask(input: {
    title: string;
    objective: string;
    complexity?: TaskComplexity;
    cluster?: string | null;
    dependsOn?: string[];
    relatedDocs?: string[];
    evidenceRequired?: EvidenceRequirement[];
    preferredModel?: string | null;
    agentId?: string;
    /** Repo paths/globs this task will touch; used as a path lock while claimed. */
    scope?: string[];
  }): Promise<CreateTaskOutput> {
    this.ensureInitialized();

    const scope = normalizeTaskScope(input.scope);
    const complexity = input.complexity ?? "medium";
    const evidenceRequired =
      input.evidenceRequired ?? this.config.default_evidence;
    const depTaskIds = (input.dependsOn ?? []).map(normalizeTaskIdRef);
    const clusterLink = input.cluster ? formatWikilink(input.cluster) : null;
    const dependsOnLinks = depTaskIds.map((d) => formatWikilink(d));
    const relatedDocLinks = (input.relatedDocs ?? []).map(formatWikilink);
    const initialStatus = depTaskIds.length > 0 ? "backlog" : "ready";
    const clusterSlug = clusterLink
      ? normalizeSlug(clusterLink.replace(/^\[\[|\]\]$/g, ""))
      : null;

    const body = [
      "## Objective",
      input.objective.trim(),
      "",
      "## Agent Handoff Notes",
      "",
      "## Evidence (Auto-filled by HiveMD MCP on completion)",
      "",
    ].join("\n");

    let taskId = "";
    let relPath = "";
    let parsed!: ReturnType<typeof parseTaskDocument>;
    let node!: Awaited<ReturnType<HivemdRepository["upsertNode"]>>;
    let createdTask!: TaskRecord;

    const baseTaskId = await this.repo.nextTaskId(this.workspace.id);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      if (attempt === 0) {
        taskId = baseTaskId;
      } else {
        const m = baseTaskId.match(/^(TASK-)(\d+)$/i);
        if (m) {
          const nextNum = Number.parseInt(m[2]!, 10) + attempt;
          taskId = `${m[1]!.toUpperCase()}${String(nextNum).padStart(m[2]!.length, "0")}`;
        } else {
          taskId = await this.repo.nextTaskId(this.workspace.id);
        }
      }

      if (depTaskIds.length > 0) {
        const existingTasks = await this.repo.listTasks(this.workspace.id);
        const depMap = new Map<string, string[]>();
        for (const t of existingTasks) {
          depMap.set(
            t.id.toUpperCase(),
            await this.repo.getTaskDependencies(this.workspace.id, t.id)
          );
        }
        const cycle = detectDependencyCycle(taskId, depTaskIds, depMap);
        if (cycle) {
          throw new CircularDependencyError(cycle);
        }
      }

      const frontmatter: Record<string, unknown> = {
        id: taskId,
        title: input.title,
        status: initialStatus,
        complexity,
        preferred_model: input.preferredModel ?? null,
        cluster: clusterLink,
        depends_on: dependsOnLinks,
        related_docs: relatedDocLinks,
        assignee: null,
        resolved_model: null,
        evidence_required: evidenceRequired,
        ...(scope.length > 0 ? { scope } : {}),
      };

      relPath = `tasks/${taskId}.md`;
      const markdown = serializeMarkdownDocument(frontmatter, body);
      parsed = parseTaskDocument(markdown, relPath);

      const absPath = await assertWithinVault(this.vaultPath, relPath);
      await mkdir(path.dirname(absPath), { recursive: true });
      try {
        // Reserve the file exclusively so concurrent createTask calls cannot overwrite each other
        await writeFile(absPath, markdown, { encoding: "utf8", flag: "wx" });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "EEXIST" && attempt < 4) {
          continue;
        }
        throw err;
      }

      const { contentHash } = await writeVaultFileAtomic(
        this.vaultPath,
        relPath,
        markdown
      );
      const fileStat = await stat(absPath);

      node = await this.repo.upsertNode({
        workspaceId: this.workspace.id,
        slug: parsed.slug,
        relPath,
        nodeType: "task",
        title: parsed.title,
        contentHash,
        frontmatter: parsed.frontmatter,
        wordCount: parsed.wordCount,
        mtimeMs: Math.round(fileStat.mtimeMs),
      });

      try {
        createdTask = await this.repo.createTask({
          workspaceId: this.workspace.id,
          id: taskId,
          nodeId: node.id,
          title: input.title,
          complexity,
          preferredModel: input.preferredModel ?? null,
          clusterSlug,
          dependsOnTaskIds: depTaskIds,
          evidenceRequired,
        });
        break;
      } catch (err) {
        const msg = err instanceof Error ? err.message.toLowerCase() : "";
        if (
          attempt < 4 &&
          (msg.includes("unique") || msg.includes("duplicate key"))
        ) {
          await unlink(absPath).catch(() => undefined);
          continue;
        }
        throw err;
      }
    }

    const fmEdges = extractTaskFrontmatterEdges(parsed.task);
    await this.repo.replaceNodeEdges({
      workspaceId: this.workspace.id,
      sourceNodeId: node.id,
      edges: [
        ...parsed.wikilinks.map((w) => ({
          targetSlug: w.targetSlug,
          edgeType: "wikilink" as const,
          contextSnippet: w.contextSnippet,
        })),
        ...fmEdges.map((e) => ({
          targetSlug: e.targetSlug,
          edgeType: e.edgeType,
          contextSnippet: e.raw,
        })),
      ],
    });

    if (createdTask.status !== initialStatus) {
      await this.updateTaskMarkdownFile(createdTask);
    }

    return { task: createdTask, relPath };
  }

  async handoffTask(input: {
    taskId: string;
    agentId?: string;
    nextComplexity?: TaskComplexity;
    notes: string;
    targetStatus?: "ready" | "review";
    force?: boolean;
    leaseClaimedAt?: Date;
  }): Promise<HandoffTaskOutput> {
    this.ensureInitialized();

    const agentId = input.agentId?.trim() || this.defaultAgentId;
    const updated = await this.repo.handoffTask({
      workspaceId: this.workspace.id,
      taskId: input.taskId,
      agentId,
      nextComplexity: input.nextComplexity,
      notes: input.notes,
      targetStatus: input.targetStatus ?? "ready",
      force: input.force,
      leaseClaimedAt: input.leaseClaimedAt,
    });

    const relPath = await this.updateTaskMarkdownFile(updated, (body) =>
      upsertMarkdownSection(
        body,
        "Agent Handoff Notes",
        `- [${agentId}]: ${input.notes.trim()}`,
        "append"
      )
    );

    return { task: updated, relPath };
  }

  async completeTask(input: {
    taskId: string;
    agentId?: string;
    resolvedModel?: string | null;
    evidence: unknown;
    verifyGitRepo?: boolean;
    force?: boolean;
  }): Promise<CompleteTaskOutput> {
    this.ensureInitialized();

    const agentId = input.agentId?.trim() || this.defaultAgentId;
    const existing = await this.repo.getTask(this.workspace.id, input.taskId);
    if (!existing) {
      throw new Error(`Task not found: ${input.taskId.toUpperCase()}`);
    }

    const binding = await this.repositoryBinding();
    await this.assertTaskRepository(existing.id, binding);
    if (
      binding.status !== "bound" &&
      input.verifyGitRepo !== false &&
      existing.evidenceRequired.includes("git_commit")
    ) {
      throw new EvidenceGateError([{ requirement: "git_commit", reason: binding.reason }]);
    }
    const root = binding.status === "bound" ? binding.root : undefined;

    const verifiedEvidence = await assertTaskEvidenceValid({
      required: existing.evidenceRequired,
      evidence: input.evidence,
      repoRoot: root,
      vaultRoot: this.vaultPath,
      claimedAt: existing.claimedAt,
      verifyGitRepo: input.verifyGitRepo,
    });

    const result = await this.repo.completeTask({
      workspaceId: this.workspace.id,
      taskId: existing.id,
      agentId,
      resolvedModel: input.resolvedModel ?? existing.resolvedModel,
      evidence: verifiedEvidence,
      force: input.force,
    });

    // Path-scope audit: warn (never block) when the commit touched files
    // outside the paths this task declared.
    let outOfScopeFiles: string[] = [];
    const commitSha = verifiedEvidence.git_commit?.commitSha;
    if (commitSha && root) {
      const node = await this.repo.getNodeBySlug(
        this.workspace.id,
        existing.id.toLowerCase()
      );
      const scope = parseTaskScope(node?.frontmatter);
      if (scope.length > 0) {
        const files = await listCommitFiles({
          repoRoot: root,
          commitSha,
        });
        outOfScopeFiles = findOutOfScopeFiles(files, scope);
        if (outOfScopeFiles.length > 0) {
          await this.repo.appendLog({
            workspaceId: this.workspace.id,
            taskId: existing.id,
            agentId,
            action: "task.scope_violation",
            payload: { commitSha, scope, outOfScopeFiles: outOfScopeFiles.slice(0, 50) },
          });
        }
      }
    }

    const baseEvidenceMarkdown = formatEvidenceMarkdown({
      agentId,
      resolvedModel: result.task.resolvedModel,
      evidence: verifiedEvidence,
    });
    const evidenceMarkdown =
      outOfScopeFiles.length > 0
        ? `${baseEvidenceMarkdown}\n\n> [!warning] Commit changed ${outOfScopeFiles.length} file(s) outside the task scope: ${outOfScopeFiles
            .slice(0, 10)
            .map((f) => `\`${f}\``)
            .join(", ")}${outOfScopeFiles.length > 10 ? ", …" : ""}`
        : baseEvidenceMarkdown;

    const relPath = await this.updateTaskMarkdownFile(result.task, (body) =>
      upsertMarkdownSection(
        body,
        "Evidence",
        evidenceMarkdown,
        "replace"
      )
    );

    for (const unlockedId of result.unlockedTaskIds) {
      const unlockedTask = await this.repo.getTask(
        this.workspace.id,
        unlockedId
      );
      if (unlockedTask) {
        await this.updateTaskMarkdownFile(unlockedTask);
      }
    }

    // The task branch is kept for merging; only the checkout is cleaned up.
    const worktree = root
      ? await removeTaskWorktree({ repoRoot: root, taskId: result.task.id }).catch(() => undefined)
      : undefined;

    return {
      task: result.task,
      unlockedTaskIds: result.unlockedTaskIds,
      relPath,
      ...(worktree && worktree.reason !== "no worktree" ? { worktree } : {}),
      ...(outOfScopeFiles.length > 0 ? { outOfScopeFiles } : {}),
    };
  }

  private async reapAndSyncExpiredLocks(): Promise<string[]> {
    const expiredIds = await this.repo.reapExpiredLocks(this.workspace.id);
    for (const id of expiredIds) {
      const t = await this.repo.getTask(this.workspace.id, id);
      if (t) {
        await this.updateTaskMarkdownFile(t);
      }
    }
    return expiredIds;
  }

  async listTasks(filter?: ListTasksFilter): Promise<TaskRecord[]> {
    this.ensureInitialized();
    await this.reapAndSyncExpiredLocks();
    return this.repo.listTasks(this.workspace.id, filter);
  }

  async listBoardTasks(filter?: ListTasksFilter) {
    return withTaskRecovery(this.repo, this.workspace.id, await this.listTasks(filter));
  }

  async getTask(taskId: string): Promise<{
    task: TaskRecord;
    relPath: string | null;
    markdown: string | null;
    scope: string[];
    checkpoints: TaskCheckpoint[];
    pullRequests: Awaited<ReturnType<typeof listTaskPullRequests>>;
  }> {
    this.ensureInitialized();
    await this.reapAndSyncExpiredLocks();
    const task = await this.repo.getTask(this.workspace.id, taskId);
    if (!task) {
      throw new Error(`Task not found: ${taskId.toUpperCase()}`);
    }
    const node = await this.repo.getNodeBySlug(
      this.workspace.id,
      task.id.toLowerCase()
    );
    const scope = parseTaskScope(node?.frontmatter);
    const [checkpoints, pullRequests] = await Promise.all([
      listTaskCheckpoints(this.repo, this.workspace.id, task.id),
      listTaskPullRequests(this.repo, this.workspace.id, task.id),
    ]);
    try {
      const note = await this.readVaultNoteByPathOrSlug(task.id.toLowerCase());
      return { task, relPath: note.relPath, markdown: note.content, scope, checkpoints, pullRequests };
    } catch {
      return { task, relPath: null, markdown: null, scope, checkpoints, pullRequests };
    }
  }

  async renewTaskLease(input: {
    taskId: string;
    agentId?: string;
  }): Promise<{ task: TaskRecord; leaseExpiresAt: string | null }> {
    this.ensureInitialized();
    const agentId = input.agentId?.trim() || this.defaultAgentId;
    const task = await this.repo.renewLease({
      workspaceId: this.workspace.id,
      taskId: input.taskId,
      agentId,
      leaseTtlMinutes: this.config.lease_ttl_minutes,
    });
    return {
      task,
      leaseExpiresAt: task.leaseExpiresAt
        ? task.leaseExpiresAt.toISOString()
        : null,
    };
  }

  async recommendModel(input: {
    taskId?: string;
    complexity?: TaskComplexity;
    currentModel?: string;
  }): Promise<{
    complexity: TaskComplexity;
    taskId: string | null;
    currentModel: string;
    currentModelCanClaim: boolean;
    routing: ReturnType<typeof resolveModelForTask>;
  }> {
    this.ensureInitialized();
    let complexity = input.complexity;
    let preferredModel: string | null = null;
    let taskId: string | null = null;
    if (input.taskId) {
      const task = await this.repo.getTask(this.workspace.id, input.taskId);
      if (!task) {
        throw new Error(`Task not found: ${input.taskId.toUpperCase()}`);
      }
      taskId = task.id;
      complexity = task.complexity;
      preferredModel = task.preferredModel ?? null;
    }
    if (!complexity) {
      throw new Error("Provide either task_id or complexity.");
    }
    const currentModel = input.currentModel?.trim() || "auto";
    const allowed = resolveAllowedComplexitiesForModel(
      currentModel,
      this.catalog
    );
    return {
      complexity,
      taskId,
      currentModel,
      currentModelCanClaim: allowed.includes(complexity),
      routing: resolveModelForTask({
        currentModel,
        taskComplexity: complexity,
        preferredModel,
        catalog: this.catalog,
      }),
    };
  }

  async releaseTaskLock(
    taskId: string,
    actorId?: string
  ): Promise<{ task: TaskRecord; relPath: string }> {
    this.ensureInitialized();
    const actor = actorId?.trim() || this.defaultAgentId;
    const updated = await this.repo.releaseLock(
      this.workspace.id,
      taskId,
      actor
    );
    const relPath = await this.updateTaskMarkdownFile(updated);
    return { task: updated, relPath };
  }

  async deleteTask(
    taskId: string,
    actorId?: string
  ): Promise<{ taskId: string; relPath: string; trashRelPath: string | null }> {
    this.ensureInitialized();
    const normalizedId = taskId.trim().toUpperCase();
    const existing = await this.repo.getTask(this.workspace.id, normalizedId);
    if (!existing) {
      throw new Error(`Task not found: ${normalizedId}`);
    }

    const node = await this.repo.getNodeBySlug(
      this.workspace.id,
      normalizedId.toLowerCase()
    );
    const relPath = node?.relPath ?? `tasks/${normalizedId}.md`;
    const absPath = await assertWithinVault(this.vaultPath, relPath);

    let trashRelPath: string | null = null;
    try {
      await access(absPath);
      trashRelPath = `.hivemark/trash/${Date.now()}-${normalizedId}.md`;
      const trashAbs = await assertWithinVault(this.vaultPath, trashRelPath);
      await mkdir(path.dirname(trashAbs), { recursive: true });
      await rename(absPath, trashAbs);
    } catch {
      trashRelPath = null;
    }

    await this.repo.deleteNodeByRelPath(this.workspace.id, relPath);
    await this.repo.appendLog({
      workspaceId: this.workspace.id,
      taskId: normalizedId,
      agentId: actorId?.trim() || this.defaultAgentId,
      action: "task.deleted",
      payload: {
        title: existing.title,
        previousStatus: existing.status,
        previousAssignee: existing.assignee,
        trashRelPath,
      },
    });

    return { taskId: normalizedId, relPath, trashRelPath };
  }

  async getBoardSummary(): Promise<{
    workspace: WorkspaceRecord;
    countsByStatus: Record<string, number>;
    tasks: TaskRecord[];
  }> {
    this.ensureInitialized();
    await this.reapAndSyncExpiredLocks();
    const tasks = await this.repo.listTasks(this.workspace.id);
    const countsByStatus: Record<string, number> = {
      backlog: 0,
      ready: 0,
      claimed: 0,
      in_progress: 0,
      review: 0,
      done: 0,
    };
    for (const t of tasks) {
      countsByStatus[t.status] = (countsByStatus[t.status] ?? 0) + 1;
    }
    return {
      workspace: this.workspace,
      countsByStatus,
      tasks,
    };
  }

  private normalizeVaultRelPath(
    relPath: string,
    allowAssetsDir = false
  ): string {
    for (let i = 0; i < relPath.length; i += 1) {
      const code = relPath.charCodeAt(i);
      if (code < 32 || code === 127) {
        throw new VaultPathError("Control characters are not allowed in vault paths");
      }
    }
    const normalized = relPath.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "").trim();
    if (!normalized) {
      throw new VaultPathError("Vault path must not be empty");
    }
    const segments = normalized.split("/");
    for (const seg of segments) {
      if (!seg || seg === "." || seg === ".." || seg.startsWith(".")) {
        throw new VaultPathError(
          `Vault path "${relPath}" contains a disallowed or hidden segment`
        );
      }
    }
    if (!allowAssetsDir && isIgnoredVaultPath(normalized)) {
      throw new VaultPathError(
        `Vault path "${relPath}" is inside an ignored or system directory`
      );
    }
    return normalized;
  }

  private assertEditableMarkdownRelPath(relPath: string): string {
    const normalized = this.normalizeVaultRelPath(relPath, false);
    if (!normalized.toLowerCase().endsWith(".md")) {
      throw new VaultPathError(
        `Only Markdown (.md) files are editable in the vault: "${relPath}"`
      );
    }
    return normalized;
  }

  private async walkVaultTree(dirAbs: string): Promise<VaultTreeEntry[]> {
    const entries = await readdir(dirAbs, { withFileTypes: true });
    const folders: VaultTreeEntry[] = [];
    const files: VaultTreeEntry[] = [];

    for (const entry of entries) {
      if (entry.name.startsWith(".") || isIgnoredVaultPath(entry.name)) {
        continue;
      }
      const fullPath = path.join(dirAbs, entry.name);
      const relPath = toVaultRelPath(this.vaultPath, fullPath);

      if (entry.isDirectory()) {
        const children = await this.walkVaultTree(fullPath);
        folders.push({
          name: entry.name,
          relPath,
          kind: "folder",
          children,
        });
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".md")) {
        files.push({
          name: entry.name,
          relPath,
          kind: "file",
          nodeType: inferNodeType(relPath),
        });
      }
    }

    folders.sort((a, b) => a.name.localeCompare(b.name));
    files.sort((a, b) => a.name.localeCompare(b.name));
    return [...folders, ...files];
  }

  async listVaultTree(): Promise<VaultTreeEntry[]> {
    this.ensureInitialized();
    const rootAbs = await assertWithinVault(this.vaultPath, ".");
    return this.walkVaultTree(rootAbs);
  }

  async readVaultFile(relPath: string): Promise<{
    relPath: string;
    content: string;
    slug: string;
    nodeType: string;
  }> {
    this.ensureInitialized();
    const normalized = this.assertEditableMarkdownRelPath(relPath);
    const absPath = await assertWithinVault(this.vaultPath, normalized);
    const content = await readFile(absPath, "utf8");
    const parsed = parseMarkdownDocument(content, normalized);
    return {
      relPath: normalized,
      content,
      slug: parsed.slug,
      nodeType: parsed.nodeType,
    };
  }

  async readVaultNoteByPathOrSlug(pathOrSlug: string): Promise<{
    relPath: string;
    content: string;
    slug: string;
    nodeType: string;
  }> {
    this.ensureInitialized();
    const raw = pathOrSlug.trim();
    if (!raw) {
      throw new VaultPathError("path_or_slug must not be empty");
    }
    if (raw.includes("/") || raw.toLowerCase().endsWith(".md")) {
      return this.readVaultFile(raw);
    }
    const slug = normalizeSlug(raw);
    const node = await this.repo.getNodeBySlug(this.workspace.id, slug);
    if (!node || node.nodeType === "phantom") {
      throw new Error(`Vault note not found: ${pathOrSlug}`);
    }
    return this.readVaultFile(node.relPath);
  }

  async writeAgentVaultNote(input: {
    relPath: string;
    content: string;
    agentId?: string;
  }): Promise<{ relPath: string; contentHash: string }> {
    this.ensureInitialized();
    const normalized = this.assertEditableMarkdownRelPath(input.relPath);
    if (normalized.toLowerCase().startsWith("tasks/")) {
      throw new VaultPathError(
        "Task files under tasks/ are managed exclusively by create_task, handoff_task, and complete_task."
      );
    }
    const result = await this.writeVaultFile(normalized, input.content);
    await this.repo.appendLog({
      workspaceId: this.workspace.id,
      taskId: null,
      agentId: input.agentId?.trim() || this.defaultAgentId,
      action: "vault.note_written",
      payload: { relPath: normalized },
    });
    return result;
  }

  async writeVaultFile(
    relPath: string,
    content: string
  ): Promise<{ relPath: string; contentHash: string }> {
    this.ensureInitialized();
    if (Buffer.byteLength(content, "utf8") > 2 * 1024 * 1024) {
      throw new VaultPathError(
        "Markdown note exceeds maximum 2 MB size limit"
      );
    }
    const normalized = this.assertEditableMarkdownRelPath(relPath);
    const { contentHash } = await writeVaultFileAtomic(
      this.vaultPath,
      normalized,
      content
    );
    await this.syncService.syncFile(normalized);
    return { relPath: normalized, contentHash };
  }

  async createVaultFolder(relPath: string): Promise<{ relPath: string }> {
    this.ensureInitialized();
    const normalized = this.normalizeVaultRelPath(relPath, false);
    const absPath = await assertWithinVault(this.vaultPath, normalized);
    await mkdir(absPath, { recursive: true });
    return { relPath: normalized };
  }

  async deleteVaultFile(relPath: string): Promise<{ relPath: string }> {
    this.ensureInitialized();
    const normalized = this.assertEditableMarkdownRelPath(relPath);
    const absPath = await assertWithinVault(this.vaultPath, normalized);
    await unlink(absPath);
    await this.repo.deleteNodeByRelPath(this.workspace.id, normalized);
    return { relPath: normalized };
  }

  private async collectMarkdownFiles(dirAbs: string): Promise<string[]> {
    const entries = await readdir(dirAbs, { withFileTypes: true });
    const collected: string[] = [];

    for (const entry of entries) {
      if (entry.name.startsWith(".") || isIgnoredVaultPath(entry.name)) {
        continue;
      }
      const fullPath = path.join(dirAbs, entry.name);
      const relPath = toVaultRelPath(this.vaultPath, fullPath);
      if (entry.isDirectory()) {
        collected.push(...(await this.collectMarkdownFiles(fullPath)));
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".md")) {
        collected.push(relPath);
      }
    }

    return collected.sort((a, b) => a.localeCompare(b));
  }

  async searchVaultContent(query: string): Promise<VaultSearchResult[]> {
    this.ensureInitialized();
    const q = query.trim().slice(0, 200).toLowerCase();
    if (!q) return [];

    const rootAbs = await assertWithinVault(this.vaultPath, ".");
    const files = await this.collectMarkdownFiles(rootAbs);
    const results: VaultSearchResult[] = [];

    for (const relPath of files) {
      const absPath = await assertWithinVault(this.vaultPath, relPath);
      const content = await readFile(absPath, "utf8");
      const parsed = parseMarkdownDocument(content, relPath);
      const lines = content.split(/\r?\n/);
      const matches: VaultSearchMatch[] = [];

      for (let idx = 0; idx < lines.length; idx += 1) {
        const lineText = lines[idx] ?? "";
        if (lineText.toLowerCase().includes(q)) {
          matches.push({
            line: idx + 1,
            text: lineText.trim().slice(0, 160),
          });
          if (matches.length >= 5) break;
        }
      }

      const pathOrTitleMatch =
        relPath.toLowerCase().includes(q) ||
        parsed.title.toLowerCase().includes(q);

      if (matches.length > 0 || pathOrTitleMatch) {
        results.push({
          relPath,
          slug: parsed.slug,
          title: parsed.title,
          nodeType: parsed.nodeType,
          matches,
        });
        if (results.length >= 40) break;
      }
    }

    return results;
  }

  async renameVaultFile(
    fromRelPath: string,
    toRelPath: string
  ): Promise<VaultRenameResult> {
    this.ensureInitialized();
    const normalizedFrom = this.assertEditableMarkdownRelPath(fromRelPath);
    const normalizedTo = this.assertEditableMarkdownRelPath(toRelPath);
    const oldSlug = normalizeSlug(path.basename(normalizedFrom).replace(/\.md$/i, ""));
    const newSlug = normalizeSlug(path.basename(normalizedTo).replace(/\.md$/i, ""));

    if (normalizedFrom === normalizedTo) {
      return {
        fromRelPath: normalizedFrom,
        toRelPath: normalizedTo,
        oldSlug,
        newSlug,
        updatedFiles: [],
      };
    }

    const fromAbs = await assertWithinVault(this.vaultPath, normalizedFrom);
    const toAbs = await assertWithinVault(this.vaultPath, normalizedTo);

    await access(fromAbs);
    let targetExists = false;
    try {
      await access(toAbs);
      targetExists = true;
    } catch {
      targetExists = false;
    }
    if (targetExists) {
      const err = new Error(
        `Vault file already exists: ${normalizedTo}`
      ) as NodeJS.ErrnoException;
      err.code = "EEXIST";
      throw err;
    }

    await mkdir(path.dirname(toAbs), { recursive: true });
    await rename(fromAbs, toAbs);
    await this.repo.deleteNodeByRelPath(this.workspace.id, normalizedFrom);
    await this.syncService.syncFile(normalizedTo);

    const updatedFiles: string[] = [];
    if (oldSlug !== newSlug) {
      const rootAbs = await assertWithinVault(this.vaultPath, ".");
      const allFiles = await this.collectMarkdownFiles(rootAbs);
      for (const rel of allFiles) {
        const abs = await assertWithinVault(this.vaultPath, rel);
        const raw = await readFile(abs, "utf8");
        let changed = false;
        const rewritten = raw.replace(
          /\[\[([^[\]\r\n]+)\]\]/g,
          (full, inner: string) => {
            const [targetAndHeading, aliasPart] = inner.split("|");
            const [targetPart, headingPart] = (targetAndHeading ?? "").split(
              "#"
            );
            const cleanTarget = normalizeSlug(
              (targetPart ?? "").trim().replace(/\.md$/i, "")
            );
            if (cleanTarget !== oldSlug) {
              return full;
            }
            changed = true;
            const headingSuffix =
              headingPart !== undefined ? `#${headingPart}` : "";
            const aliasSuffix =
              aliasPart !== undefined ? `|${aliasPart}` : "";
            return `[[${newSlug}${headingSuffix}${aliasSuffix}]]`;
          }
        );

        if (changed) {
          await writeVaultFileAtomic(this.vaultPath, rel, rewritten);
          await this.syncService.syncFile(rel);
          updatedFiles.push(rel);
        }
      }
    }

    return {
      fromRelPath: normalizedFrom,
      toRelPath: normalizedTo,
      oldSlug,
      newSlug,
      updatedFiles,
    };
  }

  private static readonly ASSET_MIME_TO_EXT: Record<string, string> = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/webp": ".webp",
    "image/gif": ".gif",
  };

  private static readonly ASSET_EXT_TO_MIME: Record<string, string> = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
  };

  async saveVaultAsset(input: {
    filename: string;
    mimeType: string;
    dataBase64: string;
  }): Promise<{
    relPath: string;
    url: string;
    mimeType: string;
    sizeBytes: number;
  }> {
    this.ensureInitialized();
    const mime = input.mimeType.trim().toLowerCase();
    const ext = HivemdService.ASSET_MIME_TO_EXT[mime];
    if (!ext) {
      throw new VaultPathError(
        `Unsupported image MIME type "${input.mimeType}". Allowed: png, jpeg, webp, gif.`
      );
    }

    const stripped = input.dataBase64.replace(
      /^data:image\/[a-z0-9.+-]+;base64,/i,
      ""
    );
    const buffer = Buffer.from(stripped, "base64");
    if (buffer.length === 0) {
      throw new VaultPathError("Image payload is empty.");
    }
    if (buffer.length > 5 * 1024 * 1024) {
      throw new VaultPathError("Image exceeds maximum 5 MB limit.");
    }
    const detectedMime = detectImageMagicMime(buffer);
    if (!detectedMime || detectedMime !== mime) {
      throw new VaultPathError(
        "Image binary signature does not match declared MIME type."
      );
    }

    const baseName = path
      .basename(input.filename, path.extname(input.filename))
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "");
    const safeStem = baseName || "image";
    const suffix = randomBytes(4).toString("hex");
    const relPath = `assets/${Date.now()}-${suffix}-${safeStem}${ext}`;
    const absPath = await assertWithinVault(this.vaultPath, relPath);
    await mkdir(path.dirname(absPath), { recursive: true });
    await writeFile(absPath, buffer);

    return {
      relPath,
      url: `/api/vault/asset?path=${encodeURIComponent(relPath)}`,
      mimeType: mime,
      sizeBytes: buffer.length,
    };
  }

  async readVaultAsset(
    relPath: string
  ): Promise<{ buffer: Buffer; mimeType: string }> {
    this.ensureInitialized();
    const normalized = this.normalizeVaultRelPath(relPath, true);
    if (!normalized.startsWith("assets/")) {
      throw new VaultPathError(
        `Asset path must reside inside assets/: "${relPath}"`
      );
    }
    const ext = path.extname(normalized).toLowerCase();
    const mimeType = HivemdService.ASSET_EXT_TO_MIME[ext];
    if (!mimeType) {
      throw new VaultPathError(`Unsupported asset extension: "${ext}"`);
    }
    const absPath = await assertWithinVault(this.vaultPath, normalized);
    const buffer = await readFile(absPath);
    return { buffer, mimeType };
  }
}
