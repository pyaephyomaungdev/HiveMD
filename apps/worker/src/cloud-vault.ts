import {
  BUNDLED_MODEL_CATALOG,
  CircularDependencyError,
  EvidenceGateError,
  VaultPathError,
  classifyModelTier,
  detectDependencyCycle,
  detectImageMagicMime,
  extractTaskFrontmatterEdges,
  inferNodeType,
  normalizeSlug,
  normalizeTaskScope,
  parseMarkdownDocument,
  parseTaskDocument,
  resolveAllowedComplexitiesForModel,
  resolveModelForTask,
  serializeMarkdownDocument,
  upsertMarkdownSection,
  validateTaskEvidence,
  type CatalogModelEntry,
  type EvidencePayload,
  type EvidenceRequirement,
  type ReportProgressInput,
  type LinkTaskPullRequestInput,
  fetchTaskPullRequest,
  verifyGitHubCheckpoint,
  type ResumeTaskInput,
  type SubgraphEdge,
  type SubgraphNode,
  type TaskComplexity,
} from "@hivemark/core";
import {
  D1HivemarkRepository,
  WorkerD1BindingExecutor,
  claimNextTaskWithScopeGuard,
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
  type D1DatabaseLike,
  type ListTasksFilter,
  type TaskRecord,
  type WorkspaceRecord,
} from "@hivemark/db";

export interface R2ObjectBodyLike {
  arrayBuffer(): Promise<ArrayBuffer>;
  httpMetadata?: { contentType?: string };
}

export interface R2BucketLike {
  get(key: string): Promise<R2ObjectBodyLike | null>;
  put(
    key: string,
    value: ArrayBuffer | Uint8Array | string,
    options?: { httpMetadata?: { contentType?: string } }
  ): Promise<unknown>;
}

export interface CloudVaultTreeEntry {
  name: string;
  relPath: string;
  kind: "folder" | "file";
  nodeType?: string;
  children?: CloudVaultTreeEntry[];
}

const DEFAULT_SEED_FILES: Array<{ relPath: string; content: string }> = [
  {
    relPath: "clusters/module-auth.md",
    content: [
      "---",
      "id: module-auth",
      "title: Authentication & Team Sync",
      "type: cluster",
      "---",
      "",
      "# Authentication & Team Sync",
      "",
      "## Knowledge",
      "- [[auth-schema]]",
      "",
      "## Tasks",
      "- [[TASK-001]]",
      "",
    ].join("\n"),
  },
  {
    relPath: "knowledge/auth-schema.md",
    content: [
      "---",
      "id: auth-schema",
      "title: Scoped Workspace Token Architecture",
      "type: knowledge",
      "---",
      "",
      "# Scoped Workspace Token Architecture",
      "",
      "HiveMD Team Mode uses SHA-256 hashed scoped tokens (`admin`, `agent`, `viewer`) stored in Cloudflare D1.",
      "",
    ].join("\n"),
  },
  {
    relPath: "tasks/TASK-001.md",
    content: [
      "---",
      "id: TASK-001",
      "title: Verify Cloudflare D1 Team Workspace",
      "type: task",
      "status: ready",
      "complexity: low",
      "cluster: \"[[module-auth]]\"",
      "evidence_required: [git_commit, test_output]",
      "---",
      "",
      "# TASK-001: Verify Cloudflare D1 Team Workspace",
      "",
      "## Objective",
      "Confirm remote agents can claim tasks and sync Markdown notes via `/api/mcp`.",
      "",
    ].join("\n"),
  },
];

async function sha256HexWeb(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 32 || code === 127) return true;
  }
  return false;
}

function normalizeCloudPath(relPath: string): string {
  if (hasControlChar(relPath)) {
    throw new VaultPathError("Control characters are not allowed in vault paths");
  }
  const normalized = relPath
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "")
    .trim();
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
  if (
    normalized === "node_modules" ||
    normalized.startsWith("node_modules/") ||
    normalized === "_phantom" ||
    normalized.startsWith("_phantom/")
  ) {
    throw new VaultPathError(
      `Vault path "${relPath}" is inside an ignored directory`
    );
  }
  return normalized;
}

function assertCloudMarkdownPath(relPath: string): string {
  const normalized = normalizeCloudPath(relPath);
  if (!normalized.toLowerCase().endsWith(".md")) {
    throw new VaultPathError(
      `Only Markdown (.md) files are editable in the vault: "${relPath}"`
    );
  }
  return normalized;
}

function formatWikilink(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("[[") && trimmed.endsWith("]]")) return trimmed;
  return `[[${trimmed.replace(/\.md$/i, "")}]]`;
}

export class CloudHivemarkService {
  readonly repo: D1HivemarkRepository;
  readonly catalog: CatalogModelEntry[];
  readonly defaultAgentId = "cloudflare-agent";
  private workspace!: WorkspaceRecord;
  private initialized = false;

  constructor(
    db: D1DatabaseLike,
    private readonly r2Bucket?: R2BucketLike,
    private readonly workspaceSlug = "team",
    private readonly workspaceName = "HiveMD Cloud Team",
    private readonly github?: Parameters<typeof fetchTaskPullRequest>[1]
  ) {
    this.repo = new D1HivemarkRepository(new WorkerD1BindingExecutor(db));
    this.catalog = BUNDLED_MODEL_CATALOG.map((m) => ({
      ...m,
      tier: classifyModelTier(m.inputPricePerM),
    }));
  }

  async initialize(options?: { seedSampleData?: boolean }): Promise<void> {
    if (this.initialized) return;
    await this.repo.initialize();
    this.workspace = await this.repo.ensureWorkspace({
      slug: this.workspaceSlug,
      name: this.workspaceName,
      vaultPath: "cloudflare-d1://vault",
    });

    if (options?.seedSampleData) {
      const existing = await this.repo.listVaultFiles(this.workspace.id);
      if (existing.length === 0) {
        for (const seed of DEFAULT_SEED_FILES) {
          await this.writeVaultFile(seed.relPath, seed.content, "system");
        }
      }
    }
    this.initialized = true;
  }

  getWorkspace(): WorkspaceRecord {
    return this.workspace;
  }

  getRepository(): D1HivemarkRepository {
    return this.repo;
  }

  private async syncFile(relPath: string, content: string): Promise<void> {
    const parsed = parseMarkdownDocument(content, relPath);
    const contentHash = await sha256HexWeb(content);
    const node = await this.repo.upsertNode({
      workspaceId: this.workspace.id,
      slug: parsed.slug,
      relPath,
      nodeType: parsed.nodeType,
      title: parsed.title,
      contentHash,
      frontmatter: parsed.frontmatter,
      wordCount: parsed.wordCount,
      mtimeMs: Date.now(),
    });

    const edges: Array<{
      targetSlug: string;
      edgeType: "wikilink" | "cluster" | "depends_on" | "related_doc";
      contextSnippet?: string | null;
    }> = parsed.wikilinks.map((w) => ({
      targetSlug: w.targetSlug,
      edgeType: "wikilink",
      contextSnippet: w.contextSnippet,
    }));

    if (parsed.nodeType === "task") {
      const parsedTask = parseTaskDocument(content, relPath);
      const fmEdges = extractTaskFrontmatterEdges(parsedTask.task);
      for (const te of fmEdges) {
        edges.push({
          targetSlug: te.targetSlug,
          edgeType: te.edgeType,
          contextSnippet: te.raw,
        });
      }
      const dependsOnTaskIds = fmEdges
        .filter((e) => e.edgeType === "depends_on")
        .map((e) => e.targetSlug.split("/").pop()?.replace(/\.md$/i, "").toUpperCase())
        .filter((id): id is string => Boolean(id && /^TASK-\d+$/i.test(id)));
      const clusterEdge = fmEdges.find((e) => e.edgeType === "cluster");
      const clusterSlug = clusterEdge
        ? normalizeSlug(clusterEdge.targetSlug)
        : null;

      await this.repo.upsertTaskFromMarkdown({
        workspaceId: this.workspace.id,
        id: parsedTask.task.id,
        nodeId: node.id,
        title: parsedTask.task.title,
        status: parsedTask.task.status,
        complexity: parsedTask.task.complexity,
        preferredModel: parsedTask.task.preferred_model ?? null,
        resolvedModel: parsedTask.task.resolved_model ?? null,
        clusterSlug,
        assignee: parsedTask.task.assignee ?? null,
        dependsOnTaskIds,
        evidenceRequired: parsedTask.task.evidence_required,
      });
    }

    await this.repo.replaceNodeEdges({
      workspaceId: this.workspace.id,
      sourceNodeId: node.id,
      edges,
    });
  }

  async listVaultTree(): Promise<CloudVaultTreeEntry[]> {
    const files = await this.repo.listVaultFiles(this.workspace.id);
    const root: CloudVaultTreeEntry[] = [];

    const ensureFolder = (
      entries: CloudVaultTreeEntry[],
      name: string,
      relPath: string
    ): CloudVaultTreeEntry => {
      let existing = entries.find(
        (e) => e.kind === "folder" && e.name === name
      );
      if (!existing) {
        existing = { name, relPath, kind: "folder", children: [] };
        entries.push(existing);
      }
      return existing;
    };

    for (const file of files) {
      const parts = file.relPath.split("/");
      let currentList = root;
      let prefix = "";
      for (let i = 0; i < parts.length - 1; i += 1) {
        const seg = parts[i]!;
        prefix = prefix ? `${prefix}/${seg}` : seg;
        const folder = ensureFolder(currentList, seg, prefix);
        currentList = folder.children!;
      }
      const fileName = parts[parts.length - 1]!;
      currentList.push({
        name: fileName,
        relPath: file.relPath,
        kind: "file",
        nodeType: inferNodeType(file.relPath),
      });
    }

    return root;
  }

  async readVaultFile(relPath: string) {
    const normalized = assertCloudMarkdownPath(relPath);
    const file = await this.repo.getVaultFile(this.workspace.id, normalized);
    if (!file) {
      throw new Error(`Vault file not found: ${normalized}`);
    }
    const parsed = parseMarkdownDocument(file.content, normalized);
    return {
      relPath: normalized,
      content: file.content,
      slug: parsed.slug,
      nodeType: parsed.nodeType,
    };
  }

  async readVaultNoteByPathOrSlug(pathOrSlug: string) {
    const raw = pathOrSlug.trim();
    if (!raw) throw new VaultPathError("path_or_slug must not be empty");
    if (raw.includes("/") || raw.toLowerCase().endsWith(".md")) {
      return this.readVaultFile(raw);
    }
    const node = await this.repo.getNodeBySlug(
      this.workspace.id,
      normalizeSlug(raw)
    );
    if (!node || node.nodeType === "phantom") {
      throw new Error(`Vault note not found: ${pathOrSlug}`);
    }
    return this.readVaultFile(node.relPath);
  }

  async writeVaultFile(
    relPath: string,
    content: string,
    updatedBy = "system"
  ): Promise<{ relPath: string; contentHash: string }> {
    const sizeBytes = new TextEncoder().encode(content).length;
    if (sizeBytes > 2 * 1024 * 1024) {
      throw new VaultPathError("Markdown note exceeds maximum 2 MB size limit");
    }
    const normalized = assertCloudMarkdownPath(relPath);
    const contentHash = await sha256HexWeb(content);
    await this.repo.putVaultFile({
      workspaceId: this.workspace.id,
      relPath: normalized,
      content,
      contentHash,
      sizeBytes,
      updatedBy,
    });
    await this.syncFile(normalized, content);
    return { relPath: normalized, contentHash };
  }

  async writeAgentVaultNote(input: {
    relPath: string;
    content: string;
    agentId?: string;
  }): Promise<{ relPath: string; contentHash: string }> {
    const normalized = assertCloudMarkdownPath(input.relPath);
    if (normalized.toLowerCase().startsWith("tasks/")) {
      throw new VaultPathError(
        "Task files under tasks/ are managed exclusively by create_task, handoff_task, and complete_task."
      );
    }
    const res = await this.writeVaultFile(
      normalized,
      input.content,
      input.agentId ?? this.defaultAgentId
    );
    await this.repo.appendLog({
      workspaceId: this.workspace.id,
      taskId: null,
      agentId: input.agentId?.trim() || this.defaultAgentId,
      action: "vault.note_written",
      payload: { relPath: normalized },
    });
    return res;
  }

  async createVaultFolder(relPath: string): Promise<{ relPath: string }> {
    const cleaned = normalizeCloudPath(relPath).replace(/\/+$/, "");
    if (!cleaned || cleaned.includes(".")) {
      throw new VaultPathError(`Invalid folder path: "${relPath}"`);
    }
    const placeholderPath = `${cleaned}/README.md`;
    const existing = await this.repo.getVaultFile(this.workspace.id, placeholderPath);
    if (!existing) {
      const folderName = cleaned.split("/").pop() || cleaned;
      await this.writeVaultFile(
        placeholderPath,
        `# ${folderName}\n\nFolder overview for \`${cleaned}\`.\n`,
        this.defaultAgentId
      );
    }
    return { relPath: cleaned };
  }

  async renameVaultFile(
    fromRelPath: string,
    toRelPath: string
  ): Promise<{ fromRelPath: string; toRelPath: string }> {
    const normalizedFrom = assertCloudMarkdownPath(fromRelPath);
    const normalizedTo = assertCloudMarkdownPath(toRelPath);
    if (normalizedFrom === normalizedTo) {
      return { fromRelPath: normalizedFrom, toRelPath: normalizedTo };
    }
    const existingFrom = await this.repo.getVaultFile(
      this.workspace.id,
      normalizedFrom
    );
    if (!existingFrom) {
      throw new VaultPathError(`Vault file not found: ${normalizedFrom}`);
    }
    const existingTo = await this.repo.getVaultFile(
      this.workspace.id,
      normalizedTo
    );
    if (existingTo) {
      throw new VaultPathError(`Vault file already exists: ${normalizedTo}`);
    }
    await this.writeVaultFile(
      normalizedTo,
      existingFrom.content,
      this.defaultAgentId
    );
    await this.deleteVaultFile(normalizedFrom);
    return { fromRelPath: normalizedFrom, toRelPath: normalizedTo };
  }

  async deleteVaultFile(relPath: string): Promise<{ relPath: string }> {
    const normalized = assertCloudMarkdownPath(relPath);
    const deleted = await this.repo.deleteVaultFile(
      this.workspace.id,
      normalized
    );
    if (!deleted) {
      throw new Error(`Vault file not found: ${normalized}`);
    }
    await this.repo.deleteNodeByRelPath(this.workspace.id, normalized);
    return { relPath: normalized };
  }

  async searchVaultContent(query: string) {
    const q = query.trim().slice(0, 200).toLowerCase();
    if (!q) return [];
    const files = await this.repo.listVaultFiles(this.workspace.id);
    const results = [];
    for (const file of files) {
      const parsed = parseMarkdownDocument(file.content, file.relPath);
      const lines = file.content.split(/\r?\n/);
      const matches = [];
      for (let i = 0; i < lines.length; i += 1) {
        const lineText = lines[i] ?? "";
        if (lineText.toLowerCase().includes(q)) {
          matches.push({ line: i + 1, text: lineText.trim().slice(0, 160) });
          if (matches.length >= 5) break;
        }
      }
      if (
        matches.length > 0 ||
        file.relPath.toLowerCase().includes(q) ||
        parsed.title.toLowerCase().includes(q)
      ) {
        results.push({
          relPath: file.relPath,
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

  async listTasks(filter?: ListTasksFilter): Promise<TaskRecord[]> {
    await this.repo.reapExpiredLocks(this.workspace.id);
    return this.repo.listTasks(this.workspace.id, filter);
  }

  async listBoardTasks(filter?: ListTasksFilter) {
    return withTaskRecovery(this.repo, this.workspace.id, await this.listTasks(filter));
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
    scope?: string[];
  }) {
    const scope = normalizeTaskScope(input.scope);
    const nextId = await this.repo.nextTaskId(this.workspace.id);
    const relPath = `tasks/${nextId}.md`;
    const complexity = input.complexity ?? "medium";
    const dependsOn = (input.dependsOn ?? []).map((d) =>
      d.replace(/^\[\[|\]\]$/g, "").toUpperCase()
    );
    const clusterSlug = input.cluster
      ? normalizeSlug(input.cluster.replace(/^\[\[|\]\]$/g, ""))
      : null;

    const frontmatter: Record<string, unknown> = {
      id: nextId,
      title: input.title,
      type: "task",
      status: dependsOn.length > 0 ? "backlog" : "ready",
      complexity,
      evidence_required: input.evidenceRequired ?? [
        "git_commit",
        "test_output",
      ],
    };
    if (clusterSlug) frontmatter.cluster = formatWikilink(clusterSlug);
    if (dependsOn.length > 0) {
      frontmatter.depends_on = dependsOn.map((d) => formatWikilink(d));
    }
    if (input.preferredModel) frontmatter.preferred_model = input.preferredModel;
    if (scope.length > 0) frontmatter.scope = scope;

    const bodyLines = [`# ${nextId}: ${input.title}`, "", "## Objective", input.objective, ""];
    if (input.relatedDocs && input.relatedDocs.length > 0) {
      bodyLines.push("## Related Docs");
      for (const doc of input.relatedDocs) {
        bodyLines.push(`- ${formatWikilink(doc)}`);
      }
      bodyLines.push("");
    }

    if (dependsOn.length > 0) {
      const existingTasks = await this.repo.listTasks(this.workspace.id);
      const depMap = new Map<string, string[]>();
      for (const t of existingTasks) {
        depMap.set(
          t.id.toUpperCase(),
          await this.repo.getTaskDependencies(this.workspace.id, t.id)
        );
      }
      const cycle = detectDependencyCycle(nextId, dependsOn, depMap);
      if (cycle) {
        throw new CircularDependencyError(cycle);
      }
    }

    const md = serializeMarkdownDocument(frontmatter, bodyLines.join("\n"));
    await this.writeVaultFile(relPath, md, input.agentId ?? "human");
    const task = await this.repo.getTask(this.workspace.id, nextId);
    if (!task) {
      throw new CircularDependencyError([nextId]);
    }
    return { task, relPath };
  }

  async claimNextTask(input: {
    agentId?: string;
    currentModel: string;
    skills?: string[];
    clusterSlug?: string;
    taskId?: string;
  }) {
    const agentId = input.agentId?.trim() || this.defaultAgentId;
    const allowedComplexities = resolveAllowedComplexitiesForModel(
      input.currentModel,
      this.catalog
    );
    const guarded = await claimNextTaskWithScopeGuard(this.repo, {
      workspaceId: this.workspace.id,
      agentId,
      taskId: input.taskId,
      resolvedModel: input.currentModel,
      allowedComplexities,
      clusterSlug: input.clusterSlug,
    });
    const claimed = guarded.task;
    const scopeConflicts =
      guarded.conflicts.length > 0 ? guarded.conflicts : undefined;
    if (!claimed) {
      return {
        claimed: false,
        reason: scopeConflicts
          ? `No claimable task: path scopes are held by other agents (${describeScopeConflicts(scopeConflicts)})`
          : "No ready tasks available matching agent model tier",
        scopeConflicts,
      };
    }

    const modelRouting = resolveModelForTask({
      taskComplexity: claimed.complexity,
      preferredModel: claimed.preferredModel,
      currentModel: input.currentModel,
      catalog: this.catalog,
    });

    if (modelRouting.resolvedModel !== claimed.resolvedModel) {
      await this.repo.updateTaskResolvedModel(
        this.workspace.id,
        claimed.id,
        modelRouting.resolvedModel
      );
      claimed.resolvedModel = modelRouting.resolvedModel;
    }

    const relPath = `tasks/${claimed.id}.md`;
    const existingFile = await this.repo.getVaultFile(
      this.workspace.id,
      relPath
    );
    if (existingFile) {
      const parsed = parseMarkdownDocument(existingFile.content, relPath);
      const updatedMd = serializeMarkdownDocument(
        {
          ...parsed.frontmatter,
          status: claimed.status,
          assignee: claimed.assignee,
          resolved_model: claimed.resolvedModel,
        },
        parsed.body
      );
      await this.repo.putVaultFile({
        workspaceId: this.workspace.id,
        relPath,
        content: updatedMd,
        contentHash: await sha256HexWeb(updatedMd),
        sizeBytes: new TextEncoder().encode(updatedMd).length,
        updatedBy: agentId,
      });
    }

    const [checkpoint] = await listTaskCheckpoints(this.repo, this.workspace.id, claimed.id, 1);
    return {
      claimed: true,
      task: claimed,
      relPath,
      modelRouting,
      scope: guarded.scope,
      ...(scopeConflicts ? { scopeConflicts } : {}),
      ...(checkpoint ? { checkpoint } : {}),
    };
  }

  async handoffTask(input: {
    taskId: string;
    agentId?: string;
    nextComplexity?: TaskComplexity;
    notes: string;
    targetStatus?: "ready" | "review";
    force?: boolean;
    leaseClaimedAt?: Date;
  }) {
    const agentId = input.agentId?.trim() || this.defaultAgentId;
    const task = await this.repo.handoffTask({
      workspaceId: this.workspace.id,
      taskId: input.taskId,
      agentId,
      nextComplexity: input.nextComplexity,
      notes: input.notes,
      targetStatus: input.targetStatus,
      force: input.force,
      leaseClaimedAt: input.leaseClaimedAt,
    });

    const relPath = `tasks/${task.id}.md`;
    const file = await this.repo.getVaultFile(this.workspace.id, relPath);
    if (file) {
      const parsed = parseMarkdownDocument(file.content, relPath);
      const bodyWithNotes = upsertMarkdownSection(
        parsed.body,
        "Agent Handoff Notes",
        `- (${agentId}) ${input.notes}`,
        "append"
      );
      const updatedMd = serializeMarkdownDocument(
        {
          ...parsed.frontmatter,
          status: task.status,
          complexity: task.complexity,
          assignee: null,
        },
        bodyWithNotes
      );
      await this.repo.putVaultFile({
        workspaceId: this.workspace.id,
        relPath,
        content: updatedMd,
        contentHash: await sha256HexWeb(updatedMd),
        sizeBytes: new TextEncoder().encode(updatedMd).length,
        updatedBy: agentId,
      });
    }
    return { task, relPath };
  }

  async completeTask(input: {
    taskId: string;
    agentId?: string;
    resolvedModel?: string | null;
    evidence: EvidencePayload;
    force?: boolean;
  }) {
    const agentId = input.agentId?.trim() || this.defaultAgentId;
    const existing = await this.repo.getTask(this.workspace.id, input.taskId);
    if (!existing) {
      throw new Error(`Task not found: ${input.taskId}`);
    }

    const validation = await validateTaskEvidence({
      required: existing.evidenceRequired,
      evidence: input.evidence,
      repoRoot: ".",
      vaultRoot: ".",
      claimedAt: existing.claimedAt,
      verifyGitRepo: false,
    });
    if (!validation.valid) {
      throw new EvidenceGateError(validation.failures);
    }

    const result = await this.repo.completeTask({
      workspaceId: this.workspace.id,
      taskId: input.taskId,
      agentId,
      resolvedModel: input.resolvedModel,
      evidence: validation.evidence,
      force: input.force,
    });

    const relPath = `tasks/${result.task.id}.md`;
    const file = await this.repo.getVaultFile(this.workspace.id, relPath);
    if (file) {
      const parsed = parseMarkdownDocument(file.content, relPath);
      const evidenceLines = [
        input.evidence.git_commit
          ? `- **Commit**: \`${input.evidence.git_commit.commitSha}\`${input.evidence.git_commit.subject ? ` — ${input.evidence.git_commit.subject}` : ""}`
          : "",
        input.evidence.test_output
          ? `- **Tests**: \`${input.evidence.test_output.command}\` (exit ${input.evidence.test_output.exitCode}) — ${input.evidence.test_output.summary.slice(0, 400)}`
          : "",
        input.evidence.notes ? `- **Notes**: ${input.evidence.notes}` : "",
      ]
        .filter(Boolean)
        .join("\n");
      const updatedMd = serializeMarkdownDocument(
        {
          ...parsed.frontmatter,
          status: "done",
          resolved_model: result.task.resolvedModel,
        },
        upsertMarkdownSection(parsed.body, "Evidence", evidenceLines, "replace")
      );
      await this.repo.putVaultFile({
        workspaceId: this.workspace.id,
        relPath,
        content: updatedMd,
        contentHash: await sha256HexWeb(updatedMd),
        sizeBytes: new TextEncoder().encode(updatedMd).length,
        updatedBy: agentId,
      });
    }

    return {
      task: result.task,
      unlockedTaskIds: result.unlockedTaskIds,
      relPath,
    };
  }

  async getTask(taskId: string) {
    const task = await this.repo.getTask(this.workspace.id, taskId);
    if (!task) {
      throw new Error(`Task not found: ${taskId.toUpperCase()}`);
    }
    const relPath = `tasks/${task.id}.md`;
    const file = await this.repo.getVaultFile(this.workspace.id, relPath);
    const [checkpoints, pullRequests] = await Promise.all([
      listTaskCheckpoints(this.repo, this.workspace.id, task.id),
      listTaskPullRequests(this.repo, this.workspace.id, task.id),
    ]);
    return {
      task,
      relPath: file ? relPath : null,
      markdown: file ? file.content : null,
      checkpoints,
      pullRequests,
    };
  }

  async getTaskActivity(taskId: string) {
    const [checkpoints, pullRequests, events] = await Promise.all([
      listTaskCheckpoints(this.repo, this.workspace.id, taskId),
      listTaskPullRequests(this.repo, this.workspace.id, taskId),
      listTaskActivityEvents(this.repo, this.workspace.id, taskId),
    ]);
    return { checkpoints, pullRequests, events, git: reportedTaskGit(checkpoints) };
  }

  async linkPullRequest(input: LinkTaskPullRequestInput) {
    return linkTaskPullRequest(
      this.repo, this.workspace.id, this.defaultAgentId, input, this.github ?? {},
      (handoff) => this.handoffTask(handoff)
    );
  }

  async listTaskReviews(taskIds: string[]) {
    return listTaskReviews(this.repo, this.workspace.id, taskIds, this.github ?? {});
  }

  async getPullRequestSnapshot(taskId: string, linkId: string, force = false) {
    return getTaskPullRequestSnapshot(this.repo, this.workspace.id, taskId, linkId, this.github ?? {}, force);
  }

  async getPullRequestDetails(taskId: string, id: string) {
    const link = await findTaskPullRequest(this.repo, this.workspace.id, taskId, id);
    return link ? fetchTaskPullRequest(link.url, this.github) : null;
  }

  async reportProgress(input: ReportProgressInput) {
    return recordTaskProgress(this.repo, this.workspace.id, this.defaultAgentId, input);
  }

  async verifyRemoteCommit(taskId: string, checkpointId: string, save = false, actor = "dashboard") {
    const task = await this.repo.getTask(this.workspace.id, taskId);
    if (!task) return null;
    const checkpoint = await findTaskCheckpoint(this.repo, this.workspace.id, task.id, checkpointId);
    if (!checkpoint) return null;
    const result = await verifyGitHubCheckpoint(checkpoint.git, this.github ?? {});
    return save ? recordRemoteCommitVerification(this.repo, this.workspace.id, task.id, checkpoint.id, result, actor) : result;
  }

  async resumeTask(input: ResumeTaskInput) {
    const checkpoint = await getResumeCheckpoint(this.repo, this.workspace.id, input.task_id, input.checkpoint_id);
    if (checkpoint.git?.dirty && !input.previous_agent_stopped) {
      return { claimed: false, checkpoint, reason: "Confirm the previous agent has stopped and use the original checkout to recover uncommitted changes before resuming." };
    }
    const result = await this.claimNextTask({
      taskId: input.task_id,
      agentId: input.agent_id,
      currentModel: input.current_model ?? "auto",
    });
    return {
      ...result,
      checkpoint,
      ...(result.claimed && checkpoint.git ? {
        checkout: checkpoint.git.dirty
          ? "Verify the saved uncommitted changes are present in the original checkout before editing."
          : "Check out the task branch and verify that it contains the checkpoint commit before editing.",
      } : {}),
    };
  }

  async renewTaskLease(input: { taskId: string; agentId?: string }) {
    const agentId = input.agentId?.trim() || this.defaultAgentId;
    const task = await this.repo.renewLease({
      workspaceId: this.workspace.id,
      taskId: input.taskId,
      agentId,
      leaseTtlMinutes: 30,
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
  }) {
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

  async releaseTaskLock(taskId: string, actorId = "human") {
    const task = await this.repo.releaseLock(
      this.workspace.id,
      taskId,
      actorId
    );
    const relPath = `tasks/${task.id}.md`;
    const file = await this.repo.getVaultFile(this.workspace.id, relPath);
    if (file) {
      const parsed = parseMarkdownDocument(file.content, relPath);
      const updatedMd = serializeMarkdownDocument(
        {
          ...parsed.frontmatter,
          status: task.status,
          assignee: null,
        },
        parsed.body
      );
      await this.repo.putVaultFile({
        workspaceId: this.workspace.id,
        relPath,
        content: updatedMd,
        contentHash: await sha256HexWeb(updatedMd),
        sizeBytes: new TextEncoder().encode(updatedMd).length,
        updatedBy: actorId,
      });
    }
    return { task, relPath };
  }

  async getGraphContext(input: {
    taskId: string;
    depth?: 1 | 2;
    maxNodes?: number;
    maxChars?: number;
  }) {
    const depth = input.depth ?? 1;
    const slug = normalizeSlug(input.taskId);
    const sub = await this.repo.getSubgraph(
      this.workspace.id,
      slug,
      depth,
      input.maxNodes ?? 30
    );
    const docs: Array<{
      nodeId: string;
      slug: string;
      relPath: string;
      nodeType: string;
      title: string;
      depth: number;
      content: string;
      truncated: boolean;
    }> = [];
    const maxChars = input.maxChars ?? 16000;
    let remaining = maxChars;

    for (const node of sub.nodes as SubgraphNode[]) {
      if (node.nodeType === "phantom" || remaining <= 0) continue;
      const file = await this.repo.getVaultFile(this.workspace.id, node.relPath);
      if (!file) continue;
      const truncated = file.content.length > remaining;
      const slice = truncated
        ? file.content.slice(0, remaining)
        : file.content;
      remaining -= slice.length;
      docs.push({
        nodeId: node.id,
        slug: node.slug,
        relPath: node.relPath,
        nodeType: node.nodeType,
        title: node.title,
        depth: node.depth,
        content: slice,
        truncated,
      });
    }

    return {
      taskId: input.taskId.toUpperCase(),
      depth,
      rootNodeId: sub.rootNodeId,
      nodes: sub.nodes,
      edges: sub.edges as SubgraphEdge[],
      documents: docs,
    };
  }

  async saveVaultAsset(input: {
    filename: string;
    mimeType: string;
    dataBase64: string;
  }) {
    const mime = input.mimeType.trim().toLowerCase();
    const extMap: Record<string, string> = {
      "image/png": ".png",
      "image/jpeg": ".jpg",
      "image/webp": ".webp",
      "image/gif": ".gif",
    };
    const ext = extMap[mime];
    if (!ext) {
      throw new VaultPathError(
        `Unsupported image MIME type "${input.mimeType}". Allowed: png, jpeg, webp, gif.`
      );
    }

    const stripped = input.dataBase64.replace(
      /^data:image\/[a-z0-9.+-]+;base64,/i,
      ""
    );
    let binStr: string;
    try {
      binStr = atob(stripped);
    } catch {
      throw new VaultPathError("Malformed base64 image payload.");
    }
    const bytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i += 1) {
      bytes[i] = binStr.charCodeAt(i);
    }
    if (bytes.length === 0) {
      throw new VaultPathError("Image payload is empty.");
    }
    if (bytes.length > 5 * 1024 * 1024) {
      throw new VaultPathError("Image exceeds maximum 5 MB limit.");
    }

    const detected = detectImageMagicMime(bytes);
    if (!detected || detected !== mime) {
      throw new VaultPathError(
        "Image binary signature does not match declared MIME type."
      );
    }

    const stem =
      input.filename
        .replace(/\.[^.]+$/, "")
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, "-")
        .replace(/^-+|-+$/g, "") || "image";
    const rand = new Uint8Array(4);
    crypto.getRandomValues(rand);
    const suffix = Array.from(rand)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    const relPath = `assets/${Date.now()}-${suffix}-${stem}${ext}`;

    if (this.r2Bucket) {
      await this.r2Bucket.put(relPath, bytes, {
        httpMetadata: { contentType: mime },
      });
    } else {
      await this.repo.putVaultAssetFallback({
        workspaceId: this.workspace.id,
        relPath,
        mimeType: mime,
        dataBase64: stripped,
        sizeBytes: bytes.length,
      });
    }

    return {
      relPath,
      url: `/api/vault/asset?path=${encodeURIComponent(relPath)}`,
      mimeType: mime,
      sizeBytes: bytes.length,
    };
  }

  async readVaultAsset(
    relPath: string
  ): Promise<{ bytes: Uint8Array; mimeType: string }> {
    const normalized = normalizeCloudPath(relPath);
    if (!normalized.startsWith("assets/")) {
      throw new VaultPathError(
        `Asset path must reside inside assets/: "${relPath}"`
      );
    }

    if (this.r2Bucket) {
      const obj = await this.r2Bucket.get(normalized);
      if (obj) {
        const buf = await obj.arrayBuffer();
        return {
          bytes: new Uint8Array(buf),
          mimeType: obj.httpMetadata?.contentType ?? "application/octet-stream",
        };
      }
    }

    const fallback = await this.repo.getVaultAssetFallback(
      this.workspace.id,
      normalized
    );
    if (!fallback) {
      throw new Error(`Vault asset not found: ${normalized}`);
    }
    let binStr: string;
    try {
      binStr = atob(fallback.dataBase64);
    } catch {
      throw new VaultPathError("Corrupted base64 asset payload.");
    }
    const bytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i += 1) {
      bytes[i] = binStr.charCodeAt(i);
    }
    return { bytes, mimeType: fallback.mimeType };
  }
}
