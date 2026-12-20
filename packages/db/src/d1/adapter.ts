import {
  CircularDependencyError,
  assertValidTaskTransition,
  detectDependencyCycle,
  shouldPromoteBacklogTask,
  type EdgeType,
  type EvidencePayload,
  type EvidenceRequirement,
  type NodeType,
  type SubgraphEdge,
  type SubgraphNode,
  type SubgraphResult,
  type TaskComplexity,
  type TaskPullRequestSnapshot,
  type TaskStatus,
} from "@hivemark/core";
import type {
  AgentLogRecord,
  AppendLogInput,
  ClaimNextTaskInput,
  CompleteTaskInput,
  CompleteTaskResult,
  CreateTaskInput,
  CreateWorkspaceTokenInput,
  EdgeRecord,
  HandoffTaskInput,
  HivemarkRepository,
  ListTasksFilter,
  ListLogsOptions,
  ModelCatalogRecord,
  NodeRecord,
  SyncNodeEdgesInput,
  TaskRecord,
  UpsertNodeInput,
  UpsertTaskFromMarkdownInput,
  WorkspaceRecord,
  WorkspaceRole,
  WorkspaceTokenRecord,
} from "../repository.js";
import { assertCurrentTaskLease, assertRenewableLease } from "../repository.js";
import { sanitizeLogPayload } from "../sanitize.js";
import { sqliteScopeSnapshotCondition } from "../scope-guard.js";
import type { D1Executor } from "./client.js";

type D1Row = Record<string, unknown>;

const D1_BOOTSTRAP_STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS _hivemark_migrations (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS workspaces (id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, vault_path TEXT NOT NULL, clerk_org_id TEXT, created_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS nodes (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, slug TEXT NOT NULL, rel_path TEXT NOT NULL, node_type TEXT NOT NULL, title TEXT NOT NULL, content_hash TEXT NOT NULL, frontmatter_json TEXT NOT NULL DEFAULT '{}', word_count INTEGER NOT NULL DEFAULT 0, mtime_ms INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, UNIQUE(workspace_id, rel_path), UNIQUE(workspace_id, slug))`,
  `CREATE INDEX IF NOT EXISTS idx_nodes_workspace_type ON nodes(workspace_id, node_type)`,
  `CREATE TABLE IF NOT EXISTS edges (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, source_node_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE, target_node_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE, edge_type TEXT NOT NULL, context_snippet TEXT)`,
  `CREATE INDEX IF NOT EXISTS idx_edges_workspace_source ON edges(workspace_id, source_node_id)`,
  `CREATE INDEX IF NOT EXISTS idx_edges_workspace_target ON edges(workspace_id, target_node_id)`,
  `CREATE TABLE IF NOT EXISTS tasks (id TEXT NOT NULL, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, node_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE, title TEXT NOT NULL, status TEXT NOT NULL, complexity TEXT NOT NULL, preferred_model TEXT, resolved_model TEXT, cluster_slug TEXT, assignee TEXT, claimed_at INTEGER, lease_expires_at INTEGER, evidence_required_json TEXT NOT NULL DEFAULT '["git_commit","test_output"]', evidence_json TEXT, version INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (workspace_id, id))`,
  `CREATE INDEX IF NOT EXISTS idx_tasks_workspace_status_complexity ON tasks(workspace_id, status, complexity)`,
  `CREATE INDEX IF NOT EXISTS idx_tasks_lease_expires ON tasks(lease_expires_at)`,
  `CREATE TABLE IF NOT EXISTS task_dependencies (workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, task_id TEXT NOT NULL, depends_on_task_id TEXT NOT NULL, PRIMARY KEY (workspace_id, task_id, depends_on_task_id))`,
  `CREATE INDEX IF NOT EXISTS idx_task_deps_depends_on ON task_dependencies(workspace_id, depends_on_task_id)`,
  `CREATE TABLE IF NOT EXISTS agent_logs (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, task_id TEXT, agent_id TEXT NOT NULL, model TEXT, action TEXT NOT NULL, payload_json TEXT NOT NULL DEFAULT '{}', created_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS idx_logs_workspace_created ON agent_logs(workspace_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_logs_workspace_task ON agent_logs(workspace_id, task_id)`,
  `CREATE TABLE IF NOT EXISTS model_catalog (model_id TEXT PRIMARY KEY, provider TEXT NOT NULL, display_name TEXT NOT NULL, input_price_per_m REAL NOT NULL, output_price_per_m REAL NOT NULL, tier TEXT NOT NULL, context_window INTEGER NOT NULL DEFAULT 128000, capabilities_json TEXT NOT NULL DEFAULT '{}', synced_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS workspace_tokens (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, name TEXT NOT NULL, token_prefix TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, role TEXT NOT NULL, created_by TEXT NOT NULL, expires_at INTEGER, revoked_at INTEGER, last_used_at INTEGER, created_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS idx_workspace_tokens_ws ON workspace_tokens(workspace_id)`,
  `CREATE TABLE IF NOT EXISTS vault_files (workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, rel_path TEXT NOT NULL, content TEXT NOT NULL, content_hash TEXT NOT NULL, size_bytes INTEGER NOT NULL, updated_by TEXT NOT NULL DEFAULT 'system', updated_at INTEGER NOT NULL, PRIMARY KEY (workspace_id, rel_path))`,
  `CREATE TABLE IF NOT EXISTS vault_assets (workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, rel_path TEXT NOT NULL, mime_type TEXT NOT NULL, data_base64 TEXT NOT NULL, size_bytes INTEGER NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (workspace_id, rel_path))`,
];

function mapWorkspace(row: D1Row): WorkspaceRecord {
  return {
    id: String(row.id),
    slug: String(row.slug),
    name: String(row.name),
    vaultPath: String(row.vault_path),
    clerkOrgId: row.clerk_org_id == null ? null : String(row.clerk_org_id),
    createdAt: new Date(Number(row.created_at)),
  };
}

function mapNode(row: D1Row): NodeRecord {
  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id),
    slug: String(row.slug),
    relPath: String(row.rel_path),
    nodeType: String(row.node_type) as NodeType,
    title: String(row.title),
    contentHash: String(row.content_hash),
    frontmatter: JSON.parse(String(row.frontmatter_json ?? "{}")) as Record<
      string,
      unknown
    >,
    wordCount: Number(row.word_count),
    mtimeMs: Number(row.mtime_ms),
    updatedAt: new Date(Number(row.updated_at)),
  };
}

function mapTask(row: D1Row): TaskRecord {
  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id),
    nodeId: String(row.node_id),
    title: String(row.title),
    status: String(row.status) as TaskStatus,
    complexity: String(row.complexity) as TaskComplexity,
    preferredModel:
      row.preferred_model == null ? null : String(row.preferred_model),
    resolvedModel:
      row.resolved_model == null ? null : String(row.resolved_model),
    clusterSlug: row.cluster_slug == null ? null : String(row.cluster_slug),
    assignee: row.assignee == null ? null : String(row.assignee),
    claimedAt: row.claimed_at == null ? null : new Date(Number(row.claimed_at)),
    leaseExpiresAt:
      row.lease_expires_at == null
        ? null
        : new Date(Number(row.lease_expires_at)),
    evidenceRequired: JSON.parse(
      String(row.evidence_required_json ?? '["git_commit","test_output"]')
    ) as EvidenceRequirement[],
    evidence:
      row.evidence_json == null
        ? null
        : (JSON.parse(String(row.evidence_json)) as EvidencePayload),
    version: Number(row.version),
    createdAt: new Date(Number(row.created_at)),
    updatedAt: new Date(Number(row.updated_at)),
  };
}

function mapLog(row: D1Row): AgentLogRecord {
  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id),
    taskId: row.task_id == null ? null : String(row.task_id),
    agentId: String(row.agent_id),
    model: row.model == null ? null : String(row.model),
    action: String(row.action),
    payload: JSON.parse(String(row.payload_json ?? "{}")) as Record<
      string,
      unknown
    >,
    createdAt: new Date(Number(row.created_at)),
  };
}

function mapWorkspaceToken(row: D1Row): WorkspaceTokenRecord {
  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id),
    name: String(row.name),
    tokenPrefix: String(row.token_prefix),
    role: String(row.role) as WorkspaceRole,
    createdBy: String(row.created_by),
    expiresAt: row.expires_at == null ? null : new Date(Number(row.expires_at)),
    revokedAt: row.revoked_at == null ? null : new Date(Number(row.revoked_at)),
    lastUsedAt:
      row.last_used_at == null ? null : new Date(Number(row.last_used_at)),
    createdAt: new Date(Number(row.created_at)),
  };
}

export class D1HivemarkRepository implements HivemarkRepository {
  readonly dialect = "d1" as const;
  private initialized = false;

  constructor(private readonly executor: D1Executor) {}

  async initialize(): Promise<void> {
    if (this.initialized) return;
    await this.executor.batch(
      D1_BOOTSTRAP_STATEMENTS.map((sql) => ({ sql, params: [] }))
    );
    this.initialized = true;
  }

  async close(): Promise<void> {
    // D1 binding / HTTP executor is stateless
  }

  private async ensureReady(): Promise<void> {
    if (!this.initialized) {
      await this.initialize();
    }
  }

  async ensureWorkspace(input: {
    slug: string;
    name: string;
    vaultPath: string;
    clerkOrgId?: string | null;
  }): Promise<WorkspaceRecord> {
    await this.ensureReady();
    const existing = await this.executor.query<D1Row>(
      "SELECT * FROM workspaces WHERE slug = ? LIMIT 1",
      [input.slug]
    );
    if (existing[0]) {
      return mapWorkspace(existing[0]);
    }
    const id = globalThis.crypto.randomUUID();
    const nowMs = Date.now();
    await this.executor.execute(
      `INSERT INTO workspaces (id, slug, name, vault_path, clerk_org_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(slug) DO NOTHING`,
      [
        id,
        input.slug,
        input.name,
        input.vaultPath,
        input.clerkOrgId ?? null,
        nowMs,
      ]
    );
    const created = await this.executor.query<D1Row>(
      "SELECT * FROM workspaces WHERE slug = ? LIMIT 1",
      [input.slug]
    );
    return mapWorkspace(created[0]!);
  }

  async getWorkspaceBySlug(slug: string): Promise<WorkspaceRecord | null> {
    await this.ensureReady();
    const rows = await this.executor.query<D1Row>(
      "SELECT * FROM workspaces WHERE slug = ? LIMIT 1",
      [slug]
    );
    return rows[0] ? mapWorkspace(rows[0]) : null;
  }

  async upsertNode(input: UpsertNodeInput): Promise<NodeRecord> {
    await this.ensureReady();
    const nowMs = Date.now();
    const byRel = await this.executor.query<D1Row>(
      "SELECT id FROM nodes WHERE workspace_id = ? AND rel_path = ? LIMIT 1",
      [input.workspaceId, input.relPath]
    );
    const bySlug = byRel[0]
      ? null
      : await this.executor.query<D1Row>(
          "SELECT id FROM nodes WHERE workspace_id = ? AND slug = ? LIMIT 1",
          [input.workspaceId, input.slug]
        );
    const existingId = byRel[0]
      ? String(byRel[0].id)
      : bySlug?.[0]
        ? String(bySlug[0].id)
        : null;

    const frontmatterJson = JSON.stringify(input.frontmatter);
    if (existingId) {
      await this.executor.execute(
        `UPDATE nodes
         SET slug = ?, rel_path = ?, node_type = ?, title = ?, content_hash = ?,
             frontmatter_json = ?, word_count = ?, mtime_ms = ?, updated_at = ?
         WHERE id = ?`,
        [
          input.slug,
          input.relPath,
          input.nodeType,
          input.title,
          input.contentHash,
          frontmatterJson,
          input.wordCount,
          input.mtimeMs,
          nowMs,
          existingId,
        ]
      );
      const updated = await this.executor.query<D1Row>(
        "SELECT * FROM nodes WHERE id = ? LIMIT 1",
        [existingId]
      );
      return mapNode(updated[0]!);
    }

    const id = globalThis.crypto.randomUUID();
    await this.executor.execute(
      `INSERT INTO nodes (
         id, workspace_id, slug, rel_path, node_type, title, content_hash,
         frontmatter_json, word_count, mtime_ms, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.workspaceId,
        input.slug,
        input.relPath,
        input.nodeType,
        input.title,
        input.contentHash,
        frontmatterJson,
        input.wordCount,
        input.mtimeMs,
        nowMs,
      ]
    );
    const inserted = await this.executor.query<D1Row>(
      "SELECT * FROM nodes WHERE id = ? LIMIT 1",
      [id]
    );
    return mapNode(inserted[0]!);
  }

  async getNodeBySlug(
    workspaceId: string,
    slug: string
  ): Promise<NodeRecord | null> {
    await this.ensureReady();
    const rows = await this.executor.query<D1Row>(
      "SELECT * FROM nodes WHERE workspace_id = ? AND slug = ? LIMIT 1",
      [workspaceId, slug.toLowerCase()]
    );
    return rows[0] ? mapNode(rows[0]) : null;
  }

  async getNodeByRelPath(
    workspaceId: string,
    relPath: string
  ): Promise<NodeRecord | null> {
    await this.ensureReady();
    const rows = await this.executor.query<D1Row>(
      "SELECT * FROM nodes WHERE workspace_id = ? AND rel_path = ? LIMIT 1",
      [workspaceId, relPath]
    );
    return rows[0] ? mapNode(rows[0]) : null;
  }

  async listNodes(workspaceId: string): Promise<NodeRecord[]> {
    await this.ensureReady();
    const rows = await this.executor.query<D1Row>(
      "SELECT * FROM nodes WHERE workspace_id = ? ORDER BY slug ASC",
      [workspaceId]
    );
    return rows.map(mapNode);
  }

  async deleteNodeByRelPath(
    workspaceId: string,
    relPath: string
  ): Promise<void> {
    await this.ensureReady();
    const nodeRows = await this.executor.query<D1Row>(
      "SELECT id FROM nodes WHERE workspace_id = ? AND rel_path = ? LIMIT 1",
      [workspaceId, relPath]
    );
    if (nodeRows[0]) {
      const nodeId = String(nodeRows[0].id);
      const taskRows = await this.executor.query<D1Row>(
        "SELECT id FROM tasks WHERE workspace_id = ? AND node_id = ?",
        [workspaceId, nodeId]
      );
      for (const taskRow of taskRows) {
        const taskId = String(taskRow.id);
        await this.executor.execute(
          "DELETE FROM task_dependencies WHERE workspace_id = ? AND (task_id = ? OR depends_on_task_id = ?)",
          [workspaceId, taskId, taskId]
        );
      }
    }
    await this.executor.execute(
      "DELETE FROM nodes WHERE workspace_id = ? AND rel_path = ?",
      [workspaceId, relPath]
    );
  }

  async replaceNodeEdges(input: SyncNodeEdgesInput): Promise<EdgeRecord[]> {
    await this.ensureReady();
    await this.executor.execute(
      "DELETE FROM edges WHERE workspace_id = ? AND source_node_id = ?",
      [input.workspaceId, input.sourceNodeId]
    );

    const inserted: EdgeRecord[] = [];
    const seen = new Set<string>();
    const nowMs = Date.now();
    for (const edge of input.edges) {
      const targetSlug = edge.targetSlug.toLowerCase();
      const dedupeKey = `${targetSlug}:${edge.edgeType}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      let target = await this.getNodeBySlug(input.workspaceId, targetSlug);
      if (!target) {
        const phantomId = globalThis.crypto.randomUUID();
        await this.executor.execute(
          `INSERT INTO nodes (
             id, workspace_id, slug, rel_path, node_type, title, content_hash,
             frontmatter_json, word_count, mtime_ms, updated_at
           ) VALUES (?, ?, ?, ?, 'phantom', ?, 'phantom', '{}', 0, 0, ?)
           ON CONFLICT(workspace_id, slug) DO NOTHING`,
          [
            phantomId,
            input.workspaceId,
            targetSlug,
            `__phantom__/${targetSlug}`,
            edge.targetSlug,
            nowMs,
          ]
        );
        target = await this.getNodeBySlug(input.workspaceId, targetSlug);
      }
      if (!target) continue;

      const edgeId = globalThis.crypto.randomUUID();
      await this.executor.execute(
        `INSERT INTO edges (id, workspace_id, source_node_id, target_node_id, edge_type, context_snippet)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          edgeId,
          input.workspaceId,
          input.sourceNodeId,
          target.id,
          edge.edgeType,
          edge.contextSnippet ?? null,
        ]
      );
      inserted.push({
        id: edgeId,
        workspaceId: input.workspaceId,
        sourceNodeId: input.sourceNodeId,
        targetNodeId: target.id,
        edgeType: edge.edgeType,
        contextSnippet: edge.contextSnippet ?? null,
      });
    }
    return inserted;
  }

  async listEdges(workspaceId: string): Promise<EdgeRecord[]> {
    await this.ensureReady();
    const rows = await this.executor.query<D1Row>(
      "SELECT * FROM edges WHERE workspace_id = ?",
      [workspaceId]
    );
    return rows.map((r) => ({
      id: String(r.id),
      workspaceId: String(r.workspace_id),
      sourceNodeId: String(r.source_node_id),
      targetNodeId: String(r.target_node_id),
      edgeType: String(r.edge_type) as EdgeType,
      contextSnippet:
        r.context_snippet == null ? null : String(r.context_snippet),
    }));
  }

  async getSubgraph(
    workspaceId: string,
    rootSlug: string,
    depth: 1 | 2 = 1,
    maxNodes = 40
  ): Promise<SubgraphResult> {
    await this.ensureReady();
    const rootNode = await this.getNodeBySlug(workspaceId, rootSlug);
    if (!rootNode) {
      return {
        rootNodeId: "",
        depth,
        nodes: [],
        edges: [],
      };
    }

    const allNodes = await this.listNodes(workspaceId);
    const allEdges = await this.listEdges(workspaceId);
    const nodeById = new Map(allNodes.map((n) => [n.id, n]));

    const visitedDepth = new Map<string, number>([[rootNode.id, 0]]);
    const queue: Array<{ id: string; d: number }> = [{ id: rootNode.id, d: 0 }];

    while (queue.length > 0 && visitedDepth.size < maxNodes) {
      const current = queue.shift()!;
      if (current.d >= depth) continue;
      for (const edge of allEdges) {
        const neighborId =
          edge.sourceNodeId === current.id
            ? edge.targetNodeId
            : edge.targetNodeId === current.id
              ? edge.sourceNodeId
              : null;
        if (!neighborId || visitedDepth.has(neighborId)) continue;
        visitedDepth.set(neighborId, current.d + 1);
        queue.push({ id: neighborId, d: current.d + 1 });
        if (visitedDepth.size >= maxNodes) break;
      }
    }

    const subNodes: SubgraphNode[] = [];
    for (const [id, d] of visitedDepth.entries()) {
      const node = nodeById.get(id);
      if (!node) continue;
      subNodes.push({
        id: node.id,
        slug: node.slug,
        relPath: node.relPath,
        nodeType: node.nodeType,
        title: node.title,
        depth: d,
      });
    }

    const subEdges: SubgraphEdge[] = allEdges
      .filter(
        (e) =>
          visitedDepth.has(e.sourceNodeId) && visitedDepth.has(e.targetNodeId)
      )
      .map((e) => ({
        sourceNodeId: e.sourceNodeId,
        targetNodeId: e.targetNodeId,
        edgeType: e.edgeType,
        contextSnippet: e.contextSnippet,
      }));

    return {
      rootNodeId: rootNode.id,
      depth,
      nodes: subNodes,
      edges: subEdges,
    };
  }

  private async assertNoCycles(
    workspaceId: string,
    taskId: string,
    proposedDeps: string[]
  ): Promise<void> {
    if (proposedDeps.length === 0) return;
    const rows = await this.executor.query<D1Row>(
      "SELECT task_id, depends_on_task_id FROM task_dependencies WHERE workspace_id = ?",
      [workspaceId]
    );
    const map = new Map<string, string[]>();
    for (const r of rows) {
      const key = String(r.task_id).toUpperCase();
      const list = map.get(key) ?? [];
      list.push(String(r.depends_on_task_id).toUpperCase());
      map.set(key, list);
    }
    const cycle = detectDependencyCycle(taskId.toUpperCase(), proposedDeps, map);
    if (cycle) {
      throw new CircularDependencyError(cycle);
    }
  }

  private async syncTaskDependencies(
    workspaceId: string,
    taskId: string,
    dependsOnTaskIds: string[]
  ): Promise<void> {
    const normalizedId = taskId.toUpperCase();
    const uniqueDeps = Array.from(
      new Set(dependsOnTaskIds.map((d) => d.trim().toUpperCase()).filter(Boolean))
    );
    await this.assertNoCycles(workspaceId, normalizedId, uniqueDeps);

    await this.executor.execute(
      "DELETE FROM task_dependencies WHERE workspace_id = ? AND task_id = ?",
      [workspaceId, normalizedId]
    );
    for (const dep of uniqueDeps) {
      await this.executor.execute(
        "INSERT OR IGNORE INTO task_dependencies (workspace_id, task_id, depends_on_task_id) VALUES (?, ?, ?)",
        [workspaceId, normalizedId, dep]
      );
    }
  }

  async nextTaskId(workspaceId: string): Promise<string> {
    await this.ensureReady();
    const rows = await this.executor.query<D1Row>(
      "SELECT id FROM tasks WHERE workspace_id = ?",
      [workspaceId]
    );
    let maxNum = 0;
    for (const r of rows) {
      const m = /^TASK-(\d+)$/i.exec(String(r.id));
      if (m) {
        maxNum = Math.max(maxNum, Number.parseInt(m[1]!, 10));
      }
    }
    return `TASK-${String(maxNum + 1).padStart(3, "0")}`;
  }

  async createTask(input: CreateTaskInput): Promise<TaskRecord> {
    await this.ensureReady();
    const id = (input.id ?? (await this.nextTaskId(input.workspaceId))).toUpperCase();
    const deps = Array.from(
      new Set((input.dependsOnTaskIds ?? []).map((d) => d.toUpperCase()))
    );
    await this.assertNoCycles(input.workspaceId, id, deps);

    let initialStatus: TaskStatus = input.status ?? "ready";
    if (!input.status && deps.length > 0) {
      const depStatuses = await this.executor.query<D1Row>(
        "SELECT id, status FROM tasks WHERE workspace_id = ?",
        [input.workspaceId]
      );
      const statusMap = new Map(
        depStatuses.map((r) => [String(r.id).toUpperCase(), String(r.status)])
      );
      const hasIncompleteDep = deps.some((d) => statusMap.get(d) !== "done");
      if (hasIncompleteDep) {
        initialStatus = "backlog";
      }
    }

    const nowMs = Date.now();
    await this.executor.execute(
      `INSERT INTO tasks (
         id, workspace_id, node_id, title, status, complexity, preferred_model,
         resolved_model, cluster_slug, assignee, claimed_at, lease_expires_at,
         evidence_required_json, evidence_json, version, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, NULL, NULL, NULL, ?, NULL, 1, ?, ?)`,
      [
        id,
        input.workspaceId,
        input.nodeId,
        input.title,
        initialStatus,
        input.complexity,
        input.preferredModel ?? null,
        input.clusterSlug ?? null,
        JSON.stringify(input.evidenceRequired ?? ["git_commit", "test_output"]),
        nowMs,
        nowMs,
      ]
    );

    await this.syncTaskDependencies(input.workspaceId, id, deps);
    await this.appendLog({
      workspaceId: input.workspaceId,
      taskId: id,
      agentId: "human",
      action: "task.created",
      payload: { status: initialStatus, complexity: input.complexity },
    });

    const created = await this.getTask(input.workspaceId, id);
    return created!;
  }

  async upsertTaskFromMarkdown(
    input: UpsertTaskFromMarkdownInput
  ): Promise<TaskRecord> {
    await this.ensureReady();
    const id = input.id.toUpperCase();
    const deps = Array.from(
      new Set(input.dependsOnTaskIds.map((d) => d.toUpperCase()))
    );
    await this.assertNoCycles(input.workspaceId, id, deps);

    const nowMs = Date.now();
    const existing = await this.getTask(input.workspaceId, id);

    if (existing) {
      await this.executor.execute(
        `UPDATE tasks
         SET node_id = ?, title = ?, status = ?, complexity = ?, preferred_model = ?,
             resolved_model = ?, cluster_slug = ?, assignee = ?,
             evidence_required_json = ?, version = version + 1, updated_at = ?
         WHERE workspace_id = ? AND id = ?`,
        [
          input.nodeId,
          input.title,
          input.status,
          input.complexity,
          input.preferredModel,
          input.resolvedModel,
          input.clusterSlug,
          input.assignee,
          JSON.stringify(input.evidenceRequired),
          nowMs,
          input.workspaceId,
          id,
        ]
      );
    } else {
      await this.executor.execute(
        `INSERT INTO tasks (
           id, workspace_id, node_id, title, status, complexity, preferred_model,
           resolved_model, cluster_slug, assignee, claimed_at, lease_expires_at,
           evidence_required_json, evidence_json, version, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, NULL, 1, ?, ?)`,
        [
          id,
          input.workspaceId,
          input.nodeId,
          input.title,
          input.status,
          input.complexity,
          input.preferredModel,
          input.resolvedModel,
          input.clusterSlug,
          input.assignee,
          JSON.stringify(input.evidenceRequired),
          nowMs,
          nowMs,
        ]
      );
    }

    await this.syncTaskDependencies(
      input.workspaceId,
      id,
      input.dependsOnTaskIds
    );
    const updated = await this.getTask(input.workspaceId, id);
    return updated!;
  }

  async getTask(
    workspaceId: string,
    taskId: string
  ): Promise<TaskRecord | null> {
    await this.ensureReady();
    const rows = await this.executor.query<D1Row>(
      "SELECT * FROM tasks WHERE workspace_id = ? AND id = ? LIMIT 1",
      [workspaceId, taskId.toUpperCase()]
    );
    return rows[0] ? mapTask(rows[0]) : null;
  }

  async listTasks(
    workspaceId: string,
    filter: ListTasksFilter = {}
  ): Promise<TaskRecord[]> {
    await this.ensureReady();
    const clauses = ["workspace_id = ?"];
    const params: unknown[] = [workspaceId];
    if (filter.status) {
      clauses.push("status = ?");
      params.push(filter.status);
    }
    if (filter.complexity) {
      clauses.push("complexity = ?");
      params.push(filter.complexity);
    }
    if (filter.clusterSlug) {
      clauses.push("cluster_slug = ?");
      params.push(filter.clusterSlug);
    }
    if (filter.assignee) {
      clauses.push("assignee = ?");
      params.push(filter.assignee);
    }
    const rows = await this.executor.query<D1Row>(
      `SELECT * FROM tasks WHERE ${clauses.join(" AND ")} ORDER BY created_at ASC`,
      params
    );
    return rows.map(mapTask);
  }

  async getTaskDependencies(
    workspaceId: string,
    taskId: string
  ): Promise<string[]> {
    await this.ensureReady();
    const rows = await this.executor.query<D1Row>(
      "SELECT depends_on_task_id FROM task_dependencies WHERE workspace_id = ? AND task_id = ?",
      [workspaceId, taskId.toUpperCase()]
    );
    return rows.map((r) => String(r.depends_on_task_id));
  }

  async claimNextTask(input: ClaimNextTaskInput): Promise<TaskRecord | null> {
    await this.ensureReady();
    const nowMs = Date.now();
    await this.reapExpiredLocks(input.workspaceId, new Date(nowMs));

    const leaseTtlMs = (input.leaseTtlMinutes ?? 30) * 60_000;
    const leaseExpiresMs = nowMs + leaseTtlMs;

    const subClauses = ["t.workspace_id = ?", "t.status = 'ready'"];
    const subParams: unknown[] = [input.workspaceId];

    if (input.allowedComplexities && input.allowedComplexities.length > 0) {
      const placeholders = input.allowedComplexities.map(() => "?").join(", ");
      subClauses.push(`t.complexity IN (${placeholders})`);
      subParams.push(...input.allowedComplexities);
    }

    if (input.clusterSlug) {
      subClauses.push("t.cluster_slug = ?");
      subParams.push(input.clusterSlug);
    }
    if (input.taskId) {
      subClauses.push("t.id = ?");
      subParams.push(input.taskId.toUpperCase());
    }
    const excluded = (input.excludeTaskIds ?? []).map((id) => id.toUpperCase());
    if (excluded.length > 0) {
      subClauses.push(`t.id NOT IN (${excluded.map(() => "?").join(", ")})`);
      subParams.push(...excluded);
    }
    if (input.scopeSnapshot) {
      subClauses.push(sqliteScopeSnapshotCondition);
      subParams.push(JSON.stringify(input.scopeSnapshot), nowMs);
    }

    subClauses.push(
      `NOT EXISTS (
        SELECT 1
        FROM task_dependencies td
        LEFT JOIN tasks dep
          ON dep.workspace_id = td.workspace_id
         AND dep.id = td.depends_on_task_id
        WHERE td.workspace_id = t.workspace_id
          AND td.task_id = t.id
          AND COALESCE(dep.status, 'backlog') != 'done'
      )`
    );

    // Single atomic UPDATE ... WHERE id = (SELECT ...) RETURNING *
    // prevents multi-agent race conditions without interactive JS transactions.
    const sql = `
      UPDATE tasks
      SET status = 'claimed',
          assignee = ?,
          resolved_model = COALESCE(?, resolved_model),
          claimed_at = ?,
          lease_expires_at = ?,
          version = version + 1,
          updated_at = ?
      WHERE workspace_id = ?
        AND status = 'ready'
        AND id = (
          SELECT t.id
          FROM tasks t
          WHERE ${subClauses.join(" AND ")}
          ORDER BY
            CASE t.complexity
              WHEN 'low' THEN 1
              WHEN 'medium' THEN 2
              ELSE 3
            END ASC,
            t.created_at ASC
          LIMIT 1
        )
      RETURNING *
    `;

    const params: unknown[] = [
      input.agentId,
      input.preserveResolvedModel ? null : input.resolvedModel ?? null,
      nowMs,
      leaseExpiresMs,
      nowMs,
      input.workspaceId,
      ...subParams,
    ];

    const claimedRows = await this.executor.query<D1Row>(sql, params);
    if (!claimedRows[0]) return null;

    const claimed = mapTask(claimedRows[0]);
    await this.appendLog({
      workspaceId: input.workspaceId,
      taskId: claimed.id,
      agentId: input.agentId,
      model: claimed.resolvedModel,
      action: "task.claimed",
      payload: {
        complexity: claimed.complexity,
        leaseExpiresAt: new Date(leaseExpiresMs).toISOString(),
      },
    });
    return claimed;
  }

  async updateTaskResolvedModel(
    workspaceId: string,
    taskId: string,
    resolvedModel: string | null
  ): Promise<void> {
    await this.ensureReady();
    await this.executor.execute(
      "UPDATE tasks SET resolved_model = ?, updated_at = ? WHERE workspace_id = ? AND id = ?",
      [resolvedModel, Date.now(), workspaceId, taskId.toUpperCase()]
    );
  }

  async handoffTask(input: HandoffTaskInput): Promise<TaskRecord> {
    await this.ensureReady();
    const id = input.taskId.toUpperCase();
    const existing = await this.getTask(input.workspaceId, id);
    if (!existing) {
      throw new Error(`Task not found: ${id}`);
    }
    if (input.leaseClaimedAt) {
      assertCurrentTaskLease(existing, input.agentId, input.leaseClaimedAt, Date.now());
    }
    const targetStatus = input.targetStatus ?? "ready";
    assertValidTaskTransition(existing.status, targetStatus);

    const nowMs = Date.now();
    if (!input.force) {
      if (existing.assignee && existing.assignee !== input.agentId) {
        throw new Error(
          `Task ${id} is currently leased by "${existing.assignee}" (cannot be handed off by "${input.agentId}")`
        );
      }
      if (existing.leaseExpiresAt && existing.leaseExpiresAt.getTime() < nowMs) {
        throw new Error(`Lease expired for task ${id}`);
      }
    }

    const nextComplexity = input.nextComplexity ?? existing.complexity;
    const rows = await this.executor.query<D1Row>(
      `UPDATE tasks
       SET status = ?,
           complexity = ?,
           assignee = NULL,
           claimed_at = NULL,
           lease_expires_at = NULL,
           version = version + 1,
           updated_at = ?
       WHERE workspace_id = ? AND id = ? AND version = ?
         ${input.leaseClaimedAt ? "AND (lease_expires_at IS NULL OR lease_expires_at > ?)" : ""}
       RETURNING *`,
      [targetStatus, nextComplexity, nowMs, input.workspaceId, id, existing.version, ...(input.leaseClaimedAt ? [nowMs] : [])]
    );
    if (!rows[0]) {
      throw new Error(`Concurrent modification on task ${id}`);
    }
    await this.appendLog({
      workspaceId: input.workspaceId,
      taskId: id,
      agentId: input.agentId,
      model: existing.resolvedModel,
      action: "task.handed_off",
      payload: {
        fromStatus: existing.status,
        toStatus: targetStatus,
        nextComplexity,
        notes: input.notes,
      },
    });
    return mapTask(rows[0]!);
  }

  async completeTask(input: CompleteTaskInput): Promise<CompleteTaskResult> {
    await this.ensureReady();
    const id = input.taskId.toUpperCase();
    const existing = await this.getTask(input.workspaceId, id);
    if (!existing) {
      throw new Error(`Task not found: ${id}`);
    }
    assertValidTaskTransition(existing.status, "done");

    const nowMs = Date.now();
    if (!input.force) {
      if (existing.assignee && existing.assignee !== input.agentId) {
        throw new Error(
          `Task ${id} is currently leased by "${existing.assignee}" (cannot be completed by "${input.agentId}")`
        );
      }
      if (existing.leaseExpiresAt && existing.leaseExpiresAt.getTime() < nowMs) {
        throw new Error(`Lease expired for task ${id}`);
      }
    }

    const completedRows = await this.executor.query<D1Row>(
      `UPDATE tasks
       SET status = 'done',
           assignee = ?,
           resolved_model = COALESCE(?, resolved_model),
           lease_expires_at = NULL,
           evidence_json = ?,
           version = version + 1,
           updated_at = ?
       WHERE workspace_id = ? AND id = ? AND version = ?
       RETURNING *`,
      [
        input.agentId,
        input.resolvedModel ?? null,
        JSON.stringify(input.evidence),
        nowMs,
        input.workspaceId,
        id,
        existing.version,
      ]
    );
    if (!completedRows[0]) {
      throw new Error(`Concurrent modification on task ${id}`);
    }

    const dependentRows = await this.executor.query<D1Row>(
      "SELECT task_id FROM task_dependencies WHERE workspace_id = ? AND depends_on_task_id = ?",
      [input.workspaceId, id]
    );

    const unlockedTaskIds: string[] = [];
    for (const row of dependentRows) {
      const candidateId = String(row.task_id).toUpperCase();
      const candidate = await this.getTask(input.workspaceId, candidateId);
      if (!candidate || candidate.status !== "backlog") continue;

      const depRows = await this.executor.query<D1Row>(
        `SELECT td.depends_on_task_id, COALESCE(t.status, 'backlog') AS dep_status
         FROM task_dependencies td
         LEFT JOIN tasks t
           ON t.workspace_id = td.workspace_id AND t.id = td.depends_on_task_id
         WHERE td.workspace_id = ? AND td.task_id = ?`,
        [input.workspaceId, candidateId]
      );
      const depStatuses = depRows.map((d) => String(d.dep_status) as TaskStatus);
      if (shouldPromoteBacklogTask(candidate.status, depStatuses)) {
        await this.executor.execute(
          "UPDATE tasks SET status = 'ready', version = version + 1, updated_at = ? WHERE workspace_id = ? AND id = ?",
          [nowMs, input.workspaceId, candidateId]
        );
        unlockedTaskIds.push(candidateId);
        await this.appendLog({
          workspaceId: input.workspaceId,
          taskId: candidateId,
          agentId: "system",
          action: "task.unlocked",
          payload: { unlockedBy: id },
        });
      }
    }

    await this.appendLog({
      workspaceId: input.workspaceId,
      taskId: id,
      agentId: input.agentId,
      model: input.resolvedModel ?? existing.resolvedModel,
      action: "task.completed",
      payload: { unlockedTaskIds },
    });

    return {
      task: mapTask(completedRows[0]!),
      unlockedTaskIds,
    };
  }

  async releaseLock(
    workspaceId: string,
    taskId: string,
    actorId: string,
    expectedVersion?: number
  ): Promise<TaskRecord> {
    await this.ensureReady();
    const id = taskId.toUpperCase();
    const existing = await this.getTask(workspaceId, id);
    if (!existing) {
      throw new Error(`Task not found: ${id}`);
    }
    if (expectedVersion !== undefined && existing.version !== expectedVersion) {
      throw new Error(`Concurrent modification on task ${id}`);
    }
    assertValidTaskTransition(existing.status, "ready");
    const nowMs = Date.now();
    const rows = await this.executor.query<D1Row>(
      `UPDATE tasks
       SET status = 'ready',
           assignee = NULL,
           claimed_at = NULL,
           lease_expires_at = NULL,
           version = version + 1,
           updated_at = ?
       WHERE workspace_id = ? AND id = ? AND version = ?
       RETURNING *`,
      [nowMs, workspaceId, id, existing.version]
    );
    if (!rows[0]) {
      throw new Error(`Concurrent modification on task ${id}`);
    }
    await this.appendLog({
      workspaceId,
      taskId: id,
      agentId: actorId,
      action: "lock.released",
      payload: { previousAssignee: existing.assignee },
    });
    return mapTask(rows[0]!);
  }

  async renewLease(input: {
    workspaceId: string;
    taskId: string;
    agentId: string;
    leaseTtlMinutes: number;
  }): Promise<TaskRecord> {
    await this.ensureReady();
    const id = input.taskId.toUpperCase();
    const existing = await this.getTask(input.workspaceId, id);
    if (!existing) throw new Error(`Task not found: ${id}`);
    const nowMs = Date.now();
    assertRenewableLease(existing, input.agentId, nowMs);
    const leaseExpiresMs = nowMs + input.leaseTtlMinutes * 60_000;
    const rows = await this.executor.query<D1Row>(
      `UPDATE tasks
       SET lease_expires_at = ?, version = version + 1, updated_at = ?
       WHERE workspace_id = ? AND id = ? AND version = ?
       RETURNING *`,
      [leaseExpiresMs, nowMs, input.workspaceId, id, existing.version]
    );
    if (!rows[0]) {
      throw new Error(`Concurrent modification on task ${id}`);
    }
    await this.appendLog({
      workspaceId: input.workspaceId,
      taskId: id,
      agentId: input.agentId,
      action: "lease.renewed",
      payload: { leaseExpiresAt: new Date(leaseExpiresMs).toISOString() },
    });
    return mapTask(rows[0]!);
  }

  async reapExpiredLocks(
    workspaceId: string,
    now: Date = new Date()
  ): Promise<string[]> {
    await this.ensureReady();
    const nowMs = now.getTime();
    const candidates = await this.executor.query<D1Row>(
      `SELECT id, assignee, claimed_at
       FROM tasks
       WHERE workspace_id = ?
         AND status IN ('claimed', 'in_progress')
         AND lease_expires_at IS NOT NULL
         AND lease_expires_at <= ?`,
      [workspaceId, nowMs]
    );
    if (candidates.length === 0) return [];

    const previousById = new Map(
      candidates.map((row) => [
        String(row.id),
        row.assignee == null ? null : String(row.assignee),
      ])
    );

    const claimedById = new Map(candidates.map((row) => [String(row.id), row.claimed_at == null ? null : Number(row.claimed_at)]));

    const expired = await this.executor.query<D1Row>(
      `UPDATE tasks
       SET status = 'ready',
           assignee = NULL,
           claimed_at = NULL,
           lease_expires_at = NULL,
           version = version + 1,
           updated_at = ?
       WHERE workspace_id = ?
         AND status IN ('claimed', 'in_progress')
         AND lease_expires_at IS NOT NULL
         AND lease_expires_at <= ?
       RETURNING id`,
      [nowMs, workspaceId, nowMs]
    );

    const releasedIds: string[] = [];
    for (const row of expired) {
      const taskId = String(row.id);
      releasedIds.push(taskId);
      await this.appendLog({
        workspaceId,
        taskId,
        agentId: "system",
        action: "lock.expired",
        payload: { previousAssignee: previousById.get(taskId) ?? null, previousClaimedAt: claimedById.get(taskId) ?? null },
      });
    }
    return releasedIds;
  }

  async appendLog(input: AppendLogInput): Promise<AgentLogRecord> {
    await this.ensureReady();
    const id = globalThis.crypto.randomUUID();
    const createdAtMs = Date.now();
    const sanitized = sanitizeLogPayload(input.payload);
    const guard = input.leaseClaimedAt
      ? `SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (
           SELECT 1 FROM tasks WHERE workspace_id = ? AND id = ? AND assignee = ?
             AND claimed_at = ? AND status IN ('claimed', 'in_progress')
             AND (lease_expires_at IS NULL OR lease_expires_at > ?)
         )`
      : "VALUES (?, ?, ?, ?, ?, ?, ?, ?)";
    const result = await this.executor.execute(
      `INSERT INTO agent_logs (id, workspace_id, task_id, agent_id, model, action, payload_json, created_at)
       ${guard}`,
      [
        id,
        input.workspaceId,
        input.taskId ?? null,
        input.agentId,
        input.model ?? null,
        input.action,
        JSON.stringify(sanitized),
        createdAtMs,
        ...(input.leaseClaimedAt
          ? [input.workspaceId, input.taskId ?? "", input.agentId, input.leaseClaimedAt.getTime(), createdAtMs]
          : []),
      ]
    );
    if (input.leaseClaimedAt && result.changes === 0) {
      throw new Error(`Task ${input.taskId} has no matching active lease. Check agent_id and claimed_at.`);
    }
    return {
      id,
      workspaceId: input.workspaceId,
      taskId: input.taskId ?? null,
      agentId: input.agentId,
      model: input.model ?? null,
      action: input.action,
      payload: sanitized,
      createdAt: new Date(createdAtMs),
    };
  }

  async savePullRequestSnapshot(workspaceId: string, linkId: string, snapshot: TaskPullRequestSnapshot): Promise<void> {
    await this.ensureReady();
    await this.executor.execute(`UPDATE agent_logs SET payload_json = json_set(payload_json,
         '$.history', json(CASE WHEN
           json_extract(payload_json, '$.snapshot.status') IS NOT json_extract(?1, '$.status') OR
           json_extract(payload_json, '$.snapshot.ci') IS NOT json_extract(?1, '$.ci') OR
           json_extract(payload_json, '$.snapshot.review') IS NOT json_extract(?1, '$.review') OR
           json_extract(payload_json, '$.snapshot.headSha') IS NOT json_extract(?1, '$.headSha') OR
           json_extract(payload_json, '$.snapshot.mergeSha') IS NOT json_extract(?1, '$.mergeSha')
           THEN json_insert(COALESCE(json_extract(payload_json, '$.history'), '[]'), '$[#]', json(?1))
           ELSE COALESCE(json_extract(payload_json, '$.history'), '[]') END),
         '$.snapshot', json(?1))
       WHERE workspace_id = ? AND id = ? AND action = 'task.pull_request_linked'
       AND COALESCE(json_extract(payload_json, '$.snapshot.checkedAt'), '') <= ?`,
      [JSON.stringify(snapshot), workspaceId, linkId, snapshot.checkedAt]);
  }

  async listLatestTaskLogs(workspaceId: string, taskIds: string[], actions: string[]): Promise<AgentLogRecord[]> {
    if (!taskIds.length || !actions.length) return [];
    await this.ensureReady();
    const sql = `SELECT * FROM (
      SELECT agent_logs.*, ROW_NUMBER() OVER (
        PARTITION BY task_id ORDER BY created_at DESC,
        CASE WHEN action = 'lock.expired' THEN 1 ELSE 0 END, id DESC
      ) AS rank
      FROM agent_logs
      WHERE workspace_id = ?
        AND task_id IN (${taskIds.map(() => "?").join(", ")})
        AND action IN (${actions.map(() => "?").join(", ")})
    ) WHERE rank = 1`;
    const rows = await this.executor.query<D1Row>(sql, [workspaceId, ...taskIds, ...actions]);
    return rows.map(mapLog);
  }

  async listLogs(
    workspaceId: string,
    options: ListLogsOptions = {}
  ): Promise<AgentLogRecord[]> {
    await this.ensureReady();
    const clauses = ["workspace_id = ?"];
    const params: unknown[] = [workspaceId];
    if (options.taskId) {
      clauses.push("task_id = ?");
      params.push(options.taskId.toUpperCase());
    }
    if (options.agentId) {
      clauses.push("agent_id = ?");
      params.push(options.agentId);
    }
    if (options.action) {
      clauses.push("action = ?");
      params.push(options.action);
    }
    if (options.id) {
      clauses.push("id = ?");
      params.push(options.id);
    }
    const limit = Math.min(Math.max(options.limit ?? 100, 1), 500);
    params.push(limit);

    const rows = await this.executor.query<D1Row>(
      `SELECT * FROM agent_logs WHERE ${clauses.join(" AND ")} ORDER BY created_at DESC LIMIT ?`,
      params
    );
    return rows.map(mapLog);
  }

  async upsertModelCatalog(
    models: Omit<ModelCatalogRecord, "syncedAt">[]
  ): Promise<void> {
    await this.ensureReady();
    const nowMs = Date.now();
    const statements = models.map((m) => ({
      sql: `INSERT INTO model_catalog (
              model_id, provider, display_name, input_price_per_m, output_price_per_m,
              tier, context_window, capabilities_json, synced_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(model_id) DO UPDATE SET
              provider = excluded.provider,
              display_name = excluded.display_name,
              input_price_per_m = excluded.input_price_per_m,
              output_price_per_m = excluded.output_price_per_m,
              tier = excluded.tier,
              context_window = excluded.context_window,
              capabilities_json = excluded.capabilities_json,
              synced_at = excluded.synced_at`,
      params: [
        m.modelId,
        m.provider,
        m.displayName,
        m.inputPricePerM,
        m.outputPricePerM,
        m.tier,
        m.contextWindow,
        JSON.stringify(m.capabilities),
        nowMs,
      ],
    }));

    // Batch in chunks of 50 to respect D1 batch limits
    for (let i = 0; i < statements.length; i += 50) {
      await this.executor.batch(statements.slice(i, i + 50));
    }
  }

  async listModelCatalog(): Promise<ModelCatalogRecord[]> {
    await this.ensureReady();
    const rows = await this.executor.query<D1Row>(
      "SELECT * FROM model_catalog ORDER BY input_price_per_m ASC"
    );
    return rows.map((r) => ({
      modelId: String(r.model_id),
      provider: String(r.provider),
      displayName: String(r.display_name),
      inputPricePerM: Number(r.input_price_per_m),
      outputPricePerM: Number(r.output_price_per_m),
      tier: String(r.tier) as TaskComplexity,
      contextWindow: Number(r.context_window),
      capabilities: JSON.parse(String(r.capabilities_json ?? "{}")) as Record<
        string,
        unknown
      >,
      syncedAt: new Date(Number(r.synced_at)),
    }));
  }

  async createWorkspaceToken(
    input: CreateWorkspaceTokenInput
  ): Promise<WorkspaceTokenRecord> {
    await this.ensureReady();
    const id = globalThis.crypto.randomUUID();
    const nowMs = Date.now();
    const expiresMs = input.expiresAt ? input.expiresAt.getTime() : null;
    await this.executor.execute(
      `INSERT INTO workspace_tokens (
         id, workspace_id, name, token_prefix, token_hash, role, created_by,
         expires_at, revoked_at, last_used_at, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?)`,
      [
        id,
        input.workspaceId,
        input.name,
        input.tokenPrefix,
        input.tokenHash,
        input.role,
        input.createdBy,
        expiresMs,
        nowMs,
      ]
    );
    return {
      id,
      workspaceId: input.workspaceId,
      name: input.name,
      tokenPrefix: input.tokenPrefix,
      role: input.role,
      createdBy: input.createdBy,
      expiresAt: input.expiresAt ?? null,
      revokedAt: null,
      lastUsedAt: null,
      createdAt: new Date(nowMs),
    };
  }

  async verifyWorkspaceTokenHash(
    tokenHash: string,
    now: Date = new Date()
  ): Promise<{ token: WorkspaceTokenRecord; workspaceId: string } | null> {
    await this.ensureReady();
    const nowMs = now.getTime();
    const rows = await this.executor.query<D1Row>(
      `SELECT * FROM workspace_tokens
       WHERE token_hash = ?
         AND revoked_at IS NULL
         AND (expires_at IS NULL OR expires_at > ?)
       LIMIT 1`,
      [tokenHash, nowMs]
    );
    const row = rows[0];
    if (!row) return null;

    await this.executor.execute(
      "UPDATE workspace_tokens SET last_used_at = ? WHERE id = ?",
      [nowMs, String(row.id)]
    );

    const token = mapWorkspaceToken({ ...row, last_used_at: nowMs });
    return { token, workspaceId: token.workspaceId };
  }

  async listWorkspaceTokens(
    workspaceId: string
  ): Promise<WorkspaceTokenRecord[]> {
    await this.ensureReady();
    const rows = await this.executor.query<D1Row>(
      `SELECT * FROM workspace_tokens
       WHERE workspace_id = ?
       ORDER BY created_at DESC`,
      [workspaceId]
    );
    return rows.map(mapWorkspaceToken);
  }

  async revokeWorkspaceToken(
    workspaceId: string,
    tokenId: string
  ): Promise<boolean> {
    await this.ensureReady();
    const nowMs = Date.now();
    const result = await this.executor.execute(
      `UPDATE workspace_tokens
       SET revoked_at = ?
       WHERE workspace_id = ? AND id = ? AND revoked_at IS NULL`,
      [nowMs, workspaceId, tokenId]
    );
    return result.changes > 0;
  }

  // Serverless Cloudflare Vault File & Asset helpers (used by apps/worker)
  async listVaultFiles(
    workspaceId: string
  ): Promise<Array<{ relPath: string; content: string; contentHash: string; updatedAt: number }>> {
    await this.ensureReady();
    const rows = await this.executor.query<D1Row>(
      "SELECT rel_path, content, content_hash, updated_at FROM vault_files WHERE workspace_id = ? ORDER BY rel_path ASC",
      [workspaceId]
    );
    return rows.map((r) => ({
      relPath: String(r.rel_path),
      content: String(r.content),
      contentHash: String(r.content_hash),
      updatedAt: Number(r.updated_at),
    }));
  }

  async getVaultFile(
    workspaceId: string,
    relPath: string
  ): Promise<{ relPath: string; content: string; contentHash: string; updatedAt: number } | null> {
    await this.ensureReady();
    const rows = await this.executor.query<D1Row>(
      "SELECT rel_path, content, content_hash, updated_at FROM vault_files WHERE workspace_id = ? AND rel_path = ? LIMIT 1",
      [workspaceId, relPath]
    );
    const r = rows[0];
    if (!r) return null;
    return {
      relPath: String(r.rel_path),
      content: String(r.content),
      contentHash: String(r.content_hash),
      updatedAt: Number(r.updated_at),
    };
  }

  async putVaultFile(input: {
    workspaceId: string;
    relPath: string;
    content: string;
    contentHash: string;
    sizeBytes: number;
    updatedBy?: string;
  }): Promise<void> {
    await this.ensureReady();
    await this.executor.execute(
      `INSERT INTO vault_files (workspace_id, rel_path, content, content_hash, size_bytes, updated_by, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(workspace_id, rel_path) DO UPDATE SET
         content = excluded.content,
         content_hash = excluded.content_hash,
         size_bytes = excluded.size_bytes,
         updated_by = excluded.updated_by,
         updated_at = excluded.updated_at`,
      [
        input.workspaceId,
        input.relPath,
        input.content,
        input.contentHash,
        input.sizeBytes,
        input.updatedBy ?? "system",
        Date.now(),
      ]
    );
  }

  async deleteVaultFile(workspaceId: string, relPath: string): Promise<boolean> {
    await this.ensureReady();
    const res = await this.executor.execute(
      "DELETE FROM vault_files WHERE workspace_id = ? AND rel_path = ?",
      [workspaceId, relPath]
    );
    return res.changes > 0;
  }

  async putVaultAssetFallback(input: {
    workspaceId: string;
    relPath: string;
    mimeType: string;
    dataBase64: string;
    sizeBytes: number;
  }): Promise<void> {
    await this.ensureReady();
    await this.executor.execute(
      `INSERT INTO vault_assets (workspace_id, rel_path, mime_type, data_base64, size_bytes, created_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(workspace_id, rel_path) DO UPDATE SET
         mime_type = excluded.mime_type,
         data_base64 = excluded.data_base64,
         size_bytes = excluded.size_bytes,
         created_at = excluded.created_at`,
      [
        input.workspaceId,
        input.relPath,
        input.mimeType,
        input.dataBase64,
        input.sizeBytes,
        Date.now(),
      ]
    );
  }

  async getVaultAssetFallback(
    workspaceId: string,
    relPath: string
  ): Promise<{ mimeType: string; dataBase64: string } | null> {
    await this.ensureReady();
    const rows = await this.executor.query<D1Row>(
      "SELECT mime_type, data_base64 FROM vault_assets WHERE workspace_id = ? AND rel_path = ? LIMIT 1",
      [workspaceId, relPath]
    );
    const r = rows[0];
    if (!r) return null;
    return {
      mimeType: String(r.mime_type),
      dataBase64: String(r.data_base64),
    };
  }
}
