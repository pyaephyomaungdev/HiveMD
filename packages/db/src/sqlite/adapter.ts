import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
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
import { ensureSqliteSchema } from "./bootstrap.js";

type SqliteRow = Record<string, unknown>;

function sleepSync(ms: number): void {
  const buf = new SharedArrayBuffer(4);
  const view = new Int32Array(buf);
  Atomics.wait(view, 0, 0, ms);
}

function isSqliteBusyError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const msg = error.message.toLowerCase();
  const code = (error as { code?: string; errcode?: number }).code;
  return (
    code === "ERR_SQLITE_ERROR" &&
    (msg.includes("database is locked") || msg.includes("busy"))
  );
}

function mapWorkspace(row: SqliteRow): WorkspaceRecord {
  return {
    id: String(row.id),
    slug: String(row.slug),
    name: String(row.name),
    vaultPath: String(row.vault_path),
    clerkOrgId: row.clerk_org_id === null ? null : String(row.clerk_org_id),
    createdAt: new Date(Number(row.created_at)),
  };
}

function mapNode(row: SqliteRow): NodeRecord {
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

function mapTask(row: SqliteRow): TaskRecord {
  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id),
    nodeId: String(row.node_id),
    title: String(row.title),
    status: String(row.status) as TaskStatus,
    complexity: String(row.complexity) as TaskComplexity,
    preferredModel:
      row.preferred_model === null ? null : String(row.preferred_model),
    resolvedModel:
      row.resolved_model === null ? null : String(row.resolved_model),
    clusterSlug: row.cluster_slug === null ? null : String(row.cluster_slug),
    assignee: row.assignee === null ? null : String(row.assignee),
    claimedAt: row.claimed_at === null ? null : new Date(Number(row.claimed_at)),
    leaseExpiresAt:
      row.lease_expires_at === null ? null : new Date(Number(row.lease_expires_at)),
    evidenceRequired: JSON.parse(
      String(row.evidence_required_json ?? '["git_commit","test_output"]')
    ) as EvidenceRequirement[],
    evidence:
      row.evidence_json === null
        ? null
        : (JSON.parse(String(row.evidence_json)) as EvidencePayload),
    version: Number(row.version),
    createdAt: new Date(Number(row.created_at)),
    updatedAt: new Date(Number(row.updated_at)),
  };
}

function mapLog(row: SqliteRow): AgentLogRecord {
  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id),
    taskId: row.task_id === null ? null : String(row.task_id),
    agentId: String(row.agent_id),
    model: row.model === null ? null : String(row.model),
    action: String(row.action),
    payload: JSON.parse(String(row.payload_json ?? "{}")) as Record<
      string,
      unknown
    >,
    createdAt: new Date(Number(row.created_at)),
  };
}

export class SqliteHivemarkRepository implements HivemarkRepository {
  readonly dialect = "sqlite" as const;
  private readonly db: DatabaseSync;

  constructor(dbPath: string) {
    if (dbPath !== ":memory:") {
      mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    ensureSqliteSchema(this.db);
  }

  async close(): Promise<void> {
    this.db.close();
  }

  private withImmediateTransaction<T>(fn: () => T): T {
    const maxAttempts = 8;
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      try {
        this.db.exec("BEGIN IMMEDIATE;");
        try {
          const result = fn();
          this.db.exec("COMMIT;");
          return result;
        } catch (innerError) {
          try {
            this.db.exec("ROLLBACK;");
          } catch {
            // ignore rollback error if connection already rolled back
          }
          throw innerError;
        }
      } catch (error) {
        if (isSqliteBusyError(error) && attempt < maxAttempts - 1) {
          sleepSync(15 * (attempt + 1));
          continue;
        }
        throw error;
      }
    }
    throw new Error("Exceeded SQLite transaction retry attempts");
  }

  private insertLogSync(input: {
    workspaceId: string;
    taskId?: string | null;
    agentId: string;
    model?: string | null;
    action: string;
    payload?: Record<string, unknown>;
    nowMs?: number;
  }): AgentLogRecord {
    const id = randomUUID();
    const createdAtMs = input.nowMs ?? Date.now();
    const sanitizedPayload = sanitizeLogPayload(input.payload);
    const payloadJson = JSON.stringify(sanitizedPayload);

    this.db
      .prepare(
        `INSERT INTO agent_logs (id, workspace_id, task_id, agent_id, model, action, payload_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.workspaceId,
        input.taskId ?? null,
        input.agentId,
        input.model ?? null,
        input.action,
        payloadJson,
        createdAtMs
      );

    return {
      id,
      workspaceId: input.workspaceId,
      taskId: input.taskId ?? null,
      agentId: input.agentId,
      model: input.model ?? null,
      action: input.action,
      payload: sanitizedPayload,
      createdAt: new Date(createdAtMs),
    };
  }

  private getExistingDependencyMap(workspaceId: string): Map<string, string[]> {
    const rows = this.db
      .prepare(
        "SELECT task_id, depends_on_task_id FROM task_dependencies WHERE workspace_id = ?"
      )
      .all(workspaceId) as SqliteRow[];

    const map = new Map<string, string[]>();
    for (const row of rows) {
      const taskId = String(row.task_id).toUpperCase();
      const depId = String(row.depends_on_task_id).toUpperCase();
      const list = map.get(taskId) ?? [];
      list.push(depId);
      map.set(taskId, list);
    }
    return map;
  }

  private assertNoCycles(
    workspaceId: string,
    taskId: string,
    dependsOnTaskIds: string[]
  ): void {
    if (dependsOnTaskIds.length === 0) return;
    const existing = this.getExistingDependencyMap(workspaceId);
    const cycle = detectDependencyCycle(taskId, dependsOnTaskIds, existing);
    if (cycle) {
      throw new CircularDependencyError(cycle);
    }
  }

  private syncTaskDependenciesSync(
    workspaceId: string,
    taskId: string,
    dependsOnTaskIds: string[]
  ): void {
    const normalizedId = taskId.toUpperCase();
    const uniqueDeps = Array.from(
      new Set(dependsOnTaskIds.map((d) => d.trim().toUpperCase()).filter(Boolean))
    );

    this.assertNoCycles(workspaceId, normalizedId, uniqueDeps);

    this.db
      .prepare(
        "DELETE FROM task_dependencies WHERE workspace_id = ? AND task_id = ?"
      )
      .run(workspaceId, normalizedId);

    const insertStmt = this.db.prepare(
      `INSERT OR IGNORE INTO task_dependencies (workspace_id, task_id, depends_on_task_id)
       VALUES (?, ?, ?)`
    );
    for (const dep of uniqueDeps) {
      insertStmt.run(workspaceId, normalizedId, dep);
    }
  }

  private reapExpiredLocksSync(workspaceId: string, nowMs: number): string[] {
    const expired = this.db
      .prepare(
        `SELECT id, assignee FROM tasks
         WHERE workspace_id = ?
           AND status IN ('claimed', 'in_progress')
           AND lease_expires_at IS NOT NULL
           AND lease_expires_at <= ?`
      )
      .all(workspaceId, nowMs) as SqliteRow[];

    const releasedIds: string[] = [];
    const updateStmt = this.db.prepare(
      `UPDATE tasks
       SET status = 'ready',
           assignee = NULL,
           claimed_at = NULL,
           lease_expires_at = NULL,
           version = version + 1,
           updated_at = ?
       WHERE workspace_id = ? AND id = ?`
    );

    for (const row of expired) {
      const taskId = String(row.id);
      updateStmt.run(nowMs, workspaceId, taskId);
      releasedIds.push(taskId);
      this.insertLogSync({
        workspaceId,
        taskId,
        agentId: "system",
        action: "lock.expired",
        payload: { previousAssignee: row.assignee ?? null },
        nowMs,
      });
    }

    return releasedIds;
  }

  async ensureWorkspace(input: {
    slug: string;
    name: string;
    vaultPath: string;
    clerkOrgId?: string | null;
  }): Promise<WorkspaceRecord> {
    return this.withImmediateTransaction(() => {
      const existing = this.db
        .prepare("SELECT * FROM workspaces WHERE slug = ?")
        .get(input.slug) as SqliteRow | undefined;

      if (existing) {
        if (existing.vault_path !== input.vaultPath || existing.name !== input.name) {
          this.db
            .prepare(
              "UPDATE workspaces SET name = ?, vault_path = ?, clerk_org_id = COALESCE(?, clerk_org_id) WHERE id = ?"
            )
            .run(input.name, input.vaultPath, input.clerkOrgId ?? null, String(existing.id));
          const updated = this.db
            .prepare("SELECT * FROM workspaces WHERE id = ?")
            .get(String(existing.id)) as SqliteRow;
          return mapWorkspace(updated);
        }
        return mapWorkspace(existing);
      }

      const id = randomUUID();
      const nowMs = Date.now();
      this.db
        .prepare(
          `INSERT INTO workspaces (id, slug, name, vault_path, clerk_org_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
        .run(id, input.slug, input.name, input.vaultPath, input.clerkOrgId ?? null, nowMs);

      const created = this.db
        .prepare("SELECT * FROM workspaces WHERE id = ?")
        .get(id) as SqliteRow;
      return mapWorkspace(created);
    });
  }

  async getWorkspaceBySlug(slug: string): Promise<WorkspaceRecord | null> {
    const row = this.db
      .prepare("SELECT * FROM workspaces WHERE slug = ?")
      .get(slug) as SqliteRow | undefined;
    return row ? mapWorkspace(row) : null;
  }

  async upsertNode(input: UpsertNodeInput): Promise<NodeRecord> {
    return this.withImmediateTransaction(() => {
      const nowMs = Date.now();
      const fmJson = JSON.stringify(input.frontmatter);

      const existing = this.db
        .prepare(
          "SELECT * FROM nodes WHERE workspace_id = ? AND (rel_path = ? OR slug = ?)"
        )
        .get(input.workspaceId, input.relPath, input.slug) as SqliteRow | undefined;

      if (existing) {
        this.db
          .prepare(
            `UPDATE nodes
             SET slug = ?, rel_path = ?, node_type = ?, title = ?, content_hash = ?,
                 frontmatter_json = ?, word_count = ?, mtime_ms = ?, updated_at = ?
             WHERE id = ?`
          )
          .run(
            input.slug,
            input.relPath,
            input.nodeType,
            input.title,
            input.contentHash,
            fmJson,
            input.wordCount,
            input.mtimeMs,
            nowMs,
            String(existing.id)
          );

        const updated = this.db
          .prepare("SELECT * FROM nodes WHERE id = ?")
          .get(String(existing.id)) as SqliteRow;
        return mapNode(updated);
      }

      const id = randomUUID();
      this.db
        .prepare(
          `INSERT INTO nodes (id, workspace_id, slug, rel_path, node_type, title, content_hash, frontmatter_json, word_count, mtime_ms, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          input.workspaceId,
          input.slug,
          input.relPath,
          input.nodeType,
          input.title,
          input.contentHash,
          fmJson,
          input.wordCount,
          input.mtimeMs,
          nowMs
        );

      const created = this.db
        .prepare("SELECT * FROM nodes WHERE id = ?")
        .get(id) as SqliteRow;
      return mapNode(created);
    });
  }

  async getNodeBySlug(workspaceId: string, slug: string): Promise<NodeRecord | null> {
    const row = this.db
      .prepare("SELECT * FROM nodes WHERE workspace_id = ? AND slug = ?")
      .get(workspaceId, slug.toLowerCase()) as SqliteRow | undefined;
    return row ? mapNode(row) : null;
  }

  async getNodeByRelPath(
    workspaceId: string,
    relPath: string
  ): Promise<NodeRecord | null> {
    const row = this.db
      .prepare("SELECT * FROM nodes WHERE workspace_id = ? AND rel_path = ?")
      .get(workspaceId, relPath) as SqliteRow | undefined;
    return row ? mapNode(row) : null;
  }

  async listNodes(workspaceId: string): Promise<NodeRecord[]> {
    const rows = this.db
      .prepare("SELECT * FROM nodes WHERE workspace_id = ? ORDER BY rel_path ASC")
      .all(workspaceId) as SqliteRow[];
    return rows.map(mapNode);
  }

  async deleteNodeByRelPath(workspaceId: string, relPath: string): Promise<void> {
    this.withImmediateTransaction(() => {
      const nodeRow = this.db
        .prepare("SELECT id FROM nodes WHERE workspace_id = ? AND rel_path = ?")
        .get(workspaceId, relPath) as SqliteRow | undefined;

      if (nodeRow) {
        const linkedTasks = this.db
          .prepare("SELECT id FROM tasks WHERE workspace_id = ? AND node_id = ?")
          .all(workspaceId, String(nodeRow.id)) as SqliteRow[];

        const delDepStmt = this.db.prepare(
          "DELETE FROM task_dependencies WHERE workspace_id = ? AND (task_id = ? OR depends_on_task_id = ?)"
        );
        for (const t of linkedTasks) {
          const tid = String(t.id);
          delDepStmt.run(workspaceId, tid, tid);
        }
      }

      this.db
        .prepare("DELETE FROM nodes WHERE workspace_id = ? AND rel_path = ?")
        .run(workspaceId, relPath);
    });
  }

  async replaceNodeEdges(input: SyncNodeEdgesInput): Promise<EdgeRecord[]> {
    return this.withImmediateTransaction(() => {
      this.db
        .prepare("DELETE FROM edges WHERE workspace_id = ? AND source_node_id = ?")
        .run(input.workspaceId, input.sourceNodeId);

      const inserted: EdgeRecord[] = [];
      const findTarget = this.db.prepare(
        "SELECT id FROM nodes WHERE workspace_id = ? AND slug = ?"
      );
      const insertPhantom = this.db.prepare(
        `INSERT INTO nodes (id, workspace_id, slug, rel_path, node_type, title, content_hash, frontmatter_json, word_count, mtime_ms, updated_at)
         VALUES (?, ?, ?, ?, 'phantom', ?, 'phantom', '{}', 0, 0, ?)`
      );
      const insertEdge = this.db.prepare(
        `INSERT INTO edges (id, workspace_id, source_node_id, target_node_id, edge_type, context_snippet)
         VALUES (?, ?, ?, ?, ?, ?)`
      );

      const seen = new Set<string>();
      const nowMs = Date.now();

      for (const edge of input.edges) {
        const targetSlug = edge.targetSlug.toLowerCase();
        const dedupeKey = `${targetSlug}:${edge.edgeType}`;
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);

        let targetRow = findTarget.get(input.workspaceId, targetSlug) as
          | SqliteRow
          | undefined;

        if (!targetRow) {
          const phantomId = randomUUID();
          insertPhantom.run(
            phantomId,
            input.workspaceId,
            targetSlug,
            `__phantom__/${targetSlug}`,
            targetSlug,
            nowMs
          );
          targetRow = { id: phantomId };
        }

        const targetNodeId = String(targetRow.id);
        const edgeId = randomUUID();
        insertEdge.run(
          edgeId,
          input.workspaceId,
          input.sourceNodeId,
          targetNodeId,
          edge.edgeType,
          edge.contextSnippet ?? null
        );

        inserted.push({
          id: edgeId,
          workspaceId: input.workspaceId,
          sourceNodeId: input.sourceNodeId,
          targetNodeId,
          edgeType: edge.edgeType,
          contextSnippet: edge.contextSnippet ?? null,
        });
      }

      return inserted;
    });
  }

  async listEdges(workspaceId: string): Promise<EdgeRecord[]> {
    const rows = this.db
      .prepare("SELECT * FROM edges WHERE workspace_id = ?")
      .all(workspaceId) as SqliteRow[];
    return rows.map((r) => ({
      id: String(r.id),
      workspaceId: String(r.workspace_id),
      sourceNodeId: String(r.source_node_id),
      targetNodeId: String(r.target_node_id),
      edgeType: String(r.edge_type) as EdgeType,
      contextSnippet:
        r.context_snippet === null ? null : String(r.context_snippet),
    }));
  }

  async getSubgraph(
    workspaceId: string,
    rootSlug: string,
    depth: 1 | 2 = 1,
    maxNodes = 40
  ): Promise<SubgraphResult> {
    const root = this.db
      .prepare("SELECT * FROM nodes WHERE workspace_id = ? AND slug = ?")
      .get(workspaceId, rootSlug.toLowerCase()) as SqliteRow | undefined;

    if (!root) {
      return {
        rootNodeId: "",
        depth,
        nodes: [],
        edges: [],
      };
    }

    const rootId = String(root.id);
    const nodeRows = this.db
      .prepare(
        `WITH RECURSIVE traverse(node_id, depth) AS (
           SELECT ?, 0
           UNION ALL
           SELECT CASE
                    WHEN e.source_node_id = t.node_id THEN e.target_node_id
                    ELSE e.source_node_id
                  END AS node_id,
                  t.depth + 1 AS depth
           FROM traverse t
           JOIN edges e
             ON e.workspace_id = ?
            AND (e.source_node_id = t.node_id OR e.target_node_id = t.node_id)
           WHERE t.depth < ?
         ),
         ranked AS (
           SELECT node_id, MIN(depth) AS min_depth
           FROM traverse
           GROUP BY node_id
           ORDER BY min_depth ASC
           LIMIT ?
         )
         SELECT n.id, n.slug, n.rel_path, n.node_type, n.title, r.min_depth
         FROM ranked r
         JOIN nodes n ON n.id = r.node_id
         ORDER BY r.min_depth ASC, n.rel_path ASC`
      )
      .all(rootId, workspaceId, depth, maxNodes) as SqliteRow[];

    const subgraphNodes: SubgraphNode[] = nodeRows.map((r) => ({
      id: String(r.id),
      slug: String(r.slug),
      relPath: String(r.rel_path),
      nodeType: String(r.node_type) as NodeType,
      title: String(r.title),
      depth: Number(r.min_depth),
    }));

    const nodeIds = subgraphNodes.map((n) => n.id);
    if (nodeIds.length === 0) {
      return { rootNodeId: rootId, depth, nodes: [], edges: [] };
    }

    const placeholders = nodeIds.map(() => "?").join(", ");
    const edgeRows = this.db
      .prepare(
        `SELECT source_node_id, target_node_id, edge_type, context_snippet
         FROM edges
         WHERE workspace_id = ?
           AND source_node_id IN (${placeholders})
           AND target_node_id IN (${placeholders})`
      )
      .all(workspaceId, ...nodeIds, ...nodeIds) as SqliteRow[];

    const subgraphEdges: SubgraphEdge[] = edgeRows.map((r) => ({
      sourceNodeId: String(r.source_node_id),
      targetNodeId: String(r.target_node_id),
      edgeType: String(r.edge_type) as EdgeType,
      contextSnippet:
        r.context_snippet === null ? null : String(r.context_snippet),
    }));

    return {
      rootNodeId: rootId,
      depth,
      nodes: subgraphNodes,
      edges: subgraphEdges,
    };
  }

  async nextTaskId(workspaceId: string): Promise<string> {
    const rows = this.db
      .prepare("SELECT id FROM tasks WHERE workspace_id = ?")
      .all(workspaceId) as SqliteRow[];

    let maxNum = 0;
    for (const row of rows) {
      const match = String(row.id).match(/^TASK-(\d+)$/i);
      if (match?.[1]) {
        const num = Number.parseInt(match[1], 10);
        if (num > maxNum) maxNum = num;
      }
    }

    return `TASK-${String(maxNum + 1).padStart(3, "0")}`;
  }

  async createTask(input: CreateTaskInput): Promise<TaskRecord> {
    return this.withImmediateTransaction(() => {
      const nowMs = Date.now();
      const taskId = (input.id ?? this.nextTaskIdSync(input.workspaceId)).toUpperCase();
      const deps = Array.from(
        new Set((input.dependsOnTaskIds ?? []).map((d) => d.toUpperCase()))
      );
      this.syncTaskDependenciesSync(input.workspaceId, taskId, deps);

      let initialStatus: TaskStatus = input.status ?? (deps.length > 0 ? "backlog" : "ready");
      if (initialStatus === "backlog" && deps.length > 0) {
        const depStatuses = this.getDependencyStatusesSync(input.workspaceId, taskId);
        if (depStatuses.length === deps.length && shouldPromoteBacklogTask("backlog", depStatuses)) {
          initialStatus = "ready";
        }
      }

      const evidenceReq = input.evidenceRequired ?? ["git_commit", "test_output"];

      this.db
        .prepare(
          `INSERT INTO tasks (
             id, workspace_id, node_id, title, status, complexity,
             preferred_model, resolved_model, cluster_slug, assignee,
             claimed_at, lease_expires_at, evidence_required_json, evidence_json,
             version, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, NULL, NULL, NULL, ?, NULL, 1, ?, ?)`
        )
        .run(
          taskId,
          input.workspaceId,
          input.nodeId,
          input.title,
          initialStatus,
          input.complexity,
          input.preferredModel ?? null,
          input.clusterSlug ?? null,
          JSON.stringify(evidenceReq),
          nowMs,
          nowMs
        );

      this.insertLogSync({
        workspaceId: input.workspaceId,
        taskId,
        agentId: "system",
        action: "task.created",
        payload: { status: initialStatus, complexity: input.complexity },
        nowMs,
      });

      const row = this.db
        .prepare("SELECT * FROM tasks WHERE workspace_id = ? AND id = ?")
        .get(input.workspaceId, taskId) as SqliteRow;
      return mapTask(row);
    });
  }

  private nextTaskIdSync(workspaceId: string): string {
    const rows = this.db
      .prepare("SELECT id FROM tasks WHERE workspace_id = ?")
      .all(workspaceId) as SqliteRow[];
    let maxNum = 0;
    for (const row of rows) {
      const match = String(row.id).match(/^TASK-(\d+)$/i);
      if (match?.[1]) {
        const num = Number.parseInt(match[1], 10);
        if (num > maxNum) maxNum = num;
      }
    }
    return `TASK-${String(maxNum + 1).padStart(3, "0")}`;
  }

  private getDependencyStatusesSync(
    workspaceId: string,
    taskId: string
  ): TaskStatus[] {
    const rows = this.db
      .prepare(
        `SELECT t.status
         FROM task_dependencies d
         LEFT JOIN tasks t
           ON t.workspace_id = d.workspace_id AND t.id = d.depends_on_task_id
         WHERE d.workspace_id = ? AND d.task_id = ?`
      )
      .all(workspaceId, taskId.toUpperCase()) as SqliteRow[];

    return rows.map((r) =>
      r.status === null ? "backlog" : (String(r.status) as TaskStatus)
    );
  }

  async upsertTaskFromMarkdown(
    input: UpsertTaskFromMarkdownInput
  ): Promise<TaskRecord> {
    return this.withImmediateTransaction(() => {
      const nowMs = Date.now();
      const taskId = input.id.toUpperCase();
      this.syncTaskDependenciesSync(
        input.workspaceId,
        taskId,
        input.dependsOnTaskIds
      );

      const existing = this.db
        .prepare("SELECT * FROM tasks WHERE workspace_id = ? AND id = ?")
        .get(input.workspaceId, taskId) as SqliteRow | undefined;

      if (existing) {
        this.db
          .prepare(
            `UPDATE tasks
             SET node_id = ?, title = ?, status = ?, complexity = ?,
                 preferred_model = ?, resolved_model = ?, cluster_slug = ?,
                 assignee = ?, evidence_required_json = ?,
                 version = version + 1, updated_at = ?
             WHERE workspace_id = ? AND id = ?`
          )
          .run(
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
            taskId
          );
      } else {
        this.db
          .prepare(
            `INSERT INTO tasks (
               id, workspace_id, node_id, title, status, complexity,
               preferred_model, resolved_model, cluster_slug, assignee,
               claimed_at, lease_expires_at, evidence_required_json, evidence_json,
               version, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, NULL, 1, ?, ?)`
          )
          .run(
            taskId,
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
            nowMs
          );
      }

      const row = this.db
        .prepare("SELECT * FROM tasks WHERE workspace_id = ? AND id = ?")
        .get(input.workspaceId, taskId) as SqliteRow;
      return mapTask(row);
    });
  }

  async getTask(workspaceId: string, taskId: string): Promise<TaskRecord | null> {
    const row = this.db
      .prepare("SELECT * FROM tasks WHERE workspace_id = ? AND id = ?")
      .get(workspaceId, taskId.toUpperCase()) as SqliteRow | undefined;
    return row ? mapTask(row) : null;
  }

  async listTasks(
    workspaceId: string,
    filter: ListTasksFilter = {}
  ): Promise<TaskRecord[]> {
    const clauses = ["workspace_id = ?"];
    const params: (string | number)[] = [workspaceId];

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

    const rows = this.db
      .prepare(
        `SELECT * FROM tasks WHERE ${clauses.join(" AND ")} ORDER BY created_at ASC, id ASC`
      )
      .all(...params) as SqliteRow[];
    return rows.map(mapTask);
  }

  async getTaskDependencies(
    workspaceId: string,
    taskId: string
  ): Promise<string[]> {
    const rows = this.db
      .prepare(
        "SELECT depends_on_task_id FROM task_dependencies WHERE workspace_id = ? AND task_id = ? ORDER BY depends_on_task_id ASC"
      )
      .all(workspaceId, taskId.toUpperCase()) as SqliteRow[];
    return rows.map((r) => String(r.depends_on_task_id));
  }

  async claimNextTask(input: ClaimNextTaskInput): Promise<TaskRecord | null> {
    return this.withImmediateTransaction(() => {
      const nowMs = Date.now();
      this.reapExpiredLocksSync(input.workspaceId, nowMs);

      const complexities =
        input.allowedComplexities && input.allowedComplexities.length > 0
          ? input.allowedComplexities
          : (["low", "medium", "high"] as TaskComplexity[]);

      const placeholders = complexities.map(() => "?").join(", ");
      const params: (string | number)[] = [input.workspaceId, ...complexities];
      let clusterClause = "";
      if (input.clusterSlug) {
        clusterClause = " AND cluster_slug = ?";
        params.push(input.clusterSlug);
      }
      let taskClause = "";
      if (input.taskId) {
        taskClause = " AND id = ?";
        params.push(input.taskId.toUpperCase());
      }
      const excluded = (input.excludeTaskIds ?? []).map((id) => id.toUpperCase());
      if (excluded.length > 0) {
        taskClause += ` AND id NOT IN (${excluded.map(() => "?").join(", ")})`;
        params.push(...excluded);
      }
      if (input.scopeSnapshot) {
        taskClause += ` AND ${sqliteScopeSnapshotCondition}`;
        params.push(JSON.stringify(input.scopeSnapshot), nowMs);
      }

      const candidate = this.db
        .prepare(
          `SELECT t.* FROM tasks AS t
           WHERE workspace_id = ?
             AND status = 'ready'
             AND complexity IN (${placeholders})${clusterClause}${taskClause}
             AND NOT EXISTS (
               SELECT 1 FROM task_dependencies td
               LEFT JOIN tasks dep
                 ON dep.workspace_id = td.workspace_id AND dep.id = td.depends_on_task_id
               WHERE td.workspace_id = t.workspace_id
                 AND td.task_id = t.id
                 AND COALESCE(dep.status, 'backlog') != 'done'
             )
           ORDER BY created_at ASC, id ASC
           LIMIT 1`
        )
        .get(...params) as SqliteRow | undefined;

      if (!candidate) {
        return null;
      }

      const taskId = String(candidate.id);
      const ttlMs = (input.leaseTtlMinutes ?? 30) * 60_000;
      const leaseExpiresMs = nowMs + ttlMs;

      this.db
        .prepare(
          `UPDATE tasks
           SET status = 'claimed',
               assignee = ?,
               resolved_model = CASE WHEN ? THEN resolved_model ELSE ? END,
               claimed_at = ?,
               lease_expires_at = ?,
               version = version + 1,
               updated_at = ?
           WHERE workspace_id = ? AND id = ? AND status = 'ready'`
        )
        .run(
          input.agentId,
          input.preserveResolvedModel ? 1 : 0,
          input.resolvedModel ?? null,
          nowMs,
          leaseExpiresMs,
          nowMs,
          input.workspaceId,
          taskId
        );

      this.insertLogSync({
        workspaceId: input.workspaceId,
        taskId,
        agentId: input.agentId,
        model: input.resolvedModel ?? null,
        action: "task.claimed",
        payload: { leaseExpiresAt: new Date(leaseExpiresMs).toISOString() },
        nowMs,
      });

      const claimed = this.db
        .prepare("SELECT * FROM tasks WHERE workspace_id = ? AND id = ?")
        .get(input.workspaceId, taskId) as SqliteRow;
      return mapTask(claimed);
    });
  }

  async updateTaskResolvedModel(
    workspaceId: string,
    taskId: string,
    resolvedModel: string | null
  ): Promise<void> {
    this.withImmediateTransaction(() => {
      this.db
        .prepare(
          "UPDATE tasks SET resolved_model = ?, updated_at = ? WHERE workspace_id = ? AND id = ?"
        )
        .run(resolvedModel, Date.now(), workspaceId, taskId.toUpperCase());
    });
  }

  async handoffTask(input: HandoffTaskInput): Promise<TaskRecord> {
    return this.withImmediateTransaction(() => {
      const nowMs = Date.now();
      const taskId = input.taskId.toUpperCase();
      const existing = this.db
        .prepare("SELECT * FROM tasks WHERE workspace_id = ? AND id = ?")
        .get(input.workspaceId, taskId) as SqliteRow | undefined;

      if (!existing) {
        throw new Error(`Task not found: ${taskId}`);
      }

      if (input.leaseClaimedAt) {
        assertCurrentTaskLease(mapTask(existing), input.agentId, input.leaseClaimedAt, nowMs);
      }
      const currentStatus = String(existing.status) as TaskStatus;
      const targetStatus = input.targetStatus ?? "ready";
      assertValidTaskTransition(currentStatus, targetStatus);

      if (!input.force) {
        const currentAssignee = existing.assignee ? String(existing.assignee) : null;
        if (currentAssignee && currentAssignee !== input.agentId) {
          throw new Error(
            `Task ${taskId} is currently leased by "${currentAssignee}" (cannot be handed off by "${input.agentId}")`
          );
        }
        if (
          existing.lease_expires_at !== null &&
          existing.lease_expires_at !== undefined &&
          Number(existing.lease_expires_at) < nowMs
        ) {
          throw new Error(`Lease expired for task ${taskId}`);
        }
      }

      const nextComplexity =
        input.nextComplexity ?? (String(existing.complexity) as TaskComplexity);

      this.db
        .prepare(
          `UPDATE tasks
           SET status = ?,
               complexity = ?,
               assignee = NULL,
               claimed_at = NULL,
               lease_expires_at = NULL,
               version = version + 1,
               updated_at = ?
           WHERE workspace_id = ? AND id = ?`
        )
        .run(targetStatus, nextComplexity, nowMs, input.workspaceId, taskId);

      this.insertLogSync({
        workspaceId: input.workspaceId,
        taskId,
        agentId: input.agentId,
        action: "task.handed_off",
        payload: {
          fromStatus: currentStatus,
          toStatus: targetStatus,
          nextComplexity,
          notes: input.notes,
        },
        nowMs,
      });

      const updated = this.db
        .prepare("SELECT * FROM tasks WHERE workspace_id = ? AND id = ?")
        .get(input.workspaceId, taskId) as SqliteRow;
      return mapTask(updated);
    });
  }

  async completeTask(input: CompleteTaskInput): Promise<CompleteTaskResult> {
    return this.withImmediateTransaction(() => {
      const nowMs = Date.now();
      const taskId = input.taskId.toUpperCase();
      const existing = this.db
        .prepare("SELECT * FROM tasks WHERE workspace_id = ? AND id = ?")
        .get(input.workspaceId, taskId) as SqliteRow | undefined;

      if (!existing) {
        throw new Error(`Task not found: ${taskId}`);
      }

      const currentStatus = String(existing.status) as TaskStatus;
      assertValidTaskTransition(currentStatus, "done");

      if (!input.force) {
        const currentAssignee = existing.assignee ? String(existing.assignee) : null;
        if (currentAssignee && currentAssignee !== input.agentId) {
          throw new Error(
            `Task ${taskId} is currently leased by "${currentAssignee}" (cannot be completed by "${input.agentId}")`
          );
        }
        if (
          existing.lease_expires_at !== null &&
          existing.lease_expires_at !== undefined &&
          Number(existing.lease_expires_at) < nowMs
        ) {
          throw new Error(`Lease expired for task ${taskId}`);
        }
      }

      this.db
        .prepare(
          `UPDATE tasks
           SET status = 'done',
               assignee = ?,
               resolved_model = COALESCE(?, resolved_model),
               lease_expires_at = NULL,
               evidence_json = ?,
               version = version + 1,
               updated_at = ?
           WHERE workspace_id = ? AND id = ?`
        )
        .run(
          input.agentId,
          input.resolvedModel ?? null,
          JSON.stringify(input.evidence),
          nowMs,
          input.workspaceId,
          taskId
        );

      this.insertLogSync({
        workspaceId: input.workspaceId,
        taskId,
        agentId: input.agentId,
        model: input.resolvedModel ?? null,
        action: "task.completed",
        payload: {
          commitSha: input.evidence.git_commit?.commitSha ?? null,
          testSummary: input.evidence.test_output?.summary ?? null,
        },
        nowMs,
      });

      const dependents = this.db
        .prepare(
          `SELECT t.id, t.status
           FROM task_dependencies d
           JOIN tasks t
             ON t.workspace_id = d.workspace_id AND t.id = d.task_id
           WHERE d.workspace_id = ? AND d.depends_on_task_id = ? AND t.status = 'backlog'`
        )
        .all(input.workspaceId, taskId) as SqliteRow[];

      const unlockedTaskIds: string[] = [];
      const promoteStmt = this.db.prepare(
        `UPDATE tasks
         SET status = 'ready', version = version + 1, updated_at = ?
         WHERE workspace_id = ? AND id = ?`
      );

      for (const depRow of dependents) {
        const dependentId = String(depRow.id);
        const allDepStatuses = this.getDependencyStatusesSync(
          input.workspaceId,
          dependentId
        );
        if (shouldPromoteBacklogTask("backlog", allDepStatuses)) {
          promoteStmt.run(nowMs, input.workspaceId, dependentId);
          unlockedTaskIds.push(dependentId);
          this.insertLogSync({
            workspaceId: input.workspaceId,
            taskId: dependentId,
            agentId: "system",
            action: "task.unlocked",
            payload: { unlockedBy: taskId },
            nowMs,
          });
        }
      }

      const completedRow = this.db
        .prepare("SELECT * FROM tasks WHERE workspace_id = ? AND id = ?")
        .get(input.workspaceId, taskId) as SqliteRow;

      return {
        task: mapTask(completedRow),
        unlockedTaskIds,
      };
    });
  }

  async releaseLock(
    workspaceId: string,
    taskId: string,
    actorId: string,
    expectedVersion?: number
  ): Promise<TaskRecord> {
    return this.withImmediateTransaction(() => {
      const nowMs = Date.now();
      const normalizedId = taskId.toUpperCase();
      const existing = this.db
        .prepare("SELECT * FROM tasks WHERE workspace_id = ? AND id = ?")
        .get(workspaceId, normalizedId) as SqliteRow | undefined;

      if (!existing) {
        throw new Error(`Task not found: ${normalizedId}`);
      }
      if (expectedVersion !== undefined && existing.version !== expectedVersion) {
        throw new Error(`Concurrent modification on task ${normalizedId}`);
      }

      const currentStatus = String(existing.status) as TaskStatus;
      assertValidTaskTransition(currentStatus, "ready");

      this.db
        .prepare(
          `UPDATE tasks
           SET status = 'ready',
               assignee = NULL,
               claimed_at = NULL,
               lease_expires_at = NULL,
               version = version + 1,
               updated_at = ?
           WHERE workspace_id = ? AND id = ?`
        )
        .run(nowMs, workspaceId, normalizedId);

      this.insertLogSync({
        workspaceId,
        taskId: normalizedId,
        agentId: actorId,
        action: "lock.released",
        payload: { previousAssignee: existing.assignee ?? null },
        nowMs,
      });

      const updated = this.db
        .prepare("SELECT * FROM tasks WHERE workspace_id = ? AND id = ?")
        .get(workspaceId, normalizedId) as SqliteRow;
      return mapTask(updated);
    });
  }

  async renewLease(input: {
    workspaceId: string;
    taskId: string;
    agentId: string;
    leaseTtlMinutes: number;
  }): Promise<TaskRecord> {
    return this.withImmediateTransaction(() => {
      const nowMs = Date.now();
      const normalizedId = input.taskId.toUpperCase();
      const existing = this.db
        .prepare("SELECT * FROM tasks WHERE workspace_id = ? AND id = ?")
        .get(input.workspaceId, normalizedId) as SqliteRow | undefined;
      if (!existing) throw new Error(`Task not found: ${normalizedId}`);
      assertRenewableLease(
        mapTask(existing),
        input.agentId,
        nowMs
      );
      const leaseExpiresMs = nowMs + input.leaseTtlMinutes * 60_000;
      this.db
        .prepare(
          `UPDATE tasks
           SET lease_expires_at = ?, version = version + 1, updated_at = ?
           WHERE workspace_id = ? AND id = ?`
        )
        .run(leaseExpiresMs, nowMs, input.workspaceId, normalizedId);
      this.insertLogSync({
        workspaceId: input.workspaceId,
        taskId: normalizedId,
        agentId: input.agentId,
        action: "lease.renewed",
        payload: { leaseExpiresAt: new Date(leaseExpiresMs).toISOString() },
        nowMs,
      });
      const updated = this.db
        .prepare("SELECT * FROM tasks WHERE workspace_id = ? AND id = ?")
        .get(input.workspaceId, normalizedId) as SqliteRow;
      return mapTask(updated);
    });
  }

  async reapExpiredLocks(workspaceId: string, now = new Date()): Promise<string[]> {
    return this.withImmediateTransaction(() =>
      this.reapExpiredLocksSync(workspaceId, now.getTime())
    );
  }

  async appendLog(input: AppendLogInput): Promise<AgentLogRecord> {
    return this.withImmediateTransaction(() => {
      const nowMs = Date.now();
      if (input.leaseClaimedAt) {
        const row = this.db
          .prepare("SELECT * FROM tasks WHERE workspace_id = ? AND id = ?")
          .get(input.workspaceId, input.taskId ?? "") as SqliteRow | undefined;
        if (!row) throw new Error(`Task not found: ${input.taskId}`);
        assertCurrentTaskLease(mapTask(row), input.agentId, input.leaseClaimedAt, nowMs);
      }
      return this.insertLogSync({ ...input, nowMs });
    });
  }

  async savePullRequestSnapshot(workspaceId: string, linkId: string, snapshot: TaskPullRequestSnapshot): Promise<void> {
    this.db.prepare(`UPDATE agent_logs SET payload_json = json_set(payload_json,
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
       AND COALESCE(json_extract(payload_json, '$.snapshot.checkedAt'), '') <= ?`)
      .run(JSON.stringify(snapshot), workspaceId, linkId, snapshot.checkedAt);
  }

  async listLatestTaskLogs(workspaceId: string, taskIds: string[], actions: string[]): Promise<AgentLogRecord[]> {
    if (!taskIds.length || !actions.length) return [];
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
    const rows = this.db.prepare(sql).all(workspaceId, ...taskIds, ...actions) as SqliteRow[];
    return rows.map(mapLog);
  }

  async listLogs(
    workspaceId: string,
    options: ListLogsOptions = {}
  ): Promise<AgentLogRecord[]> {
    const clauses = ["workspace_id = ?"];
    const params: (string | number)[] = [workspaceId];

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

    const rows = this.db
      .prepare(
        `SELECT * FROM agent_logs WHERE ${clauses.join(" AND ")} ORDER BY created_at DESC LIMIT ?`
      )
      .all(...params) as SqliteRow[];

    return rows.map(mapLog);
  }

  async upsertModelCatalog(
    models: Omit<ModelCatalogRecord, "syncedAt">[]
  ): Promise<void> {
    this.withImmediateTransaction(() => {
      const nowMs = Date.now();
      const stmt = this.db.prepare(
        `INSERT INTO model_catalog (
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
           synced_at = excluded.synced_at`
      );

      for (const m of models) {
        stmt.run(
          m.modelId,
          m.provider,
          m.displayName,
          m.inputPricePerM,
          m.outputPricePerM,
          m.tier,
          m.contextWindow,
          JSON.stringify(m.capabilities),
          nowMs
        );
      }
    });
  }

  async listModelCatalog(): Promise<ModelCatalogRecord[]> {
    const rows = this.db
      .prepare("SELECT * FROM model_catalog ORDER BY input_price_per_m ASC")
      .all() as SqliteRow[];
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

  private mapWorkspaceToken(row: SqliteRow): WorkspaceTokenRecord {
    return {
      id: String(row.id),
      workspaceId: String(row.workspace_id),
      name: String(row.name),
      tokenPrefix: String(row.token_prefix),
      role: String(row.role) as WorkspaceRole,
      createdBy: String(row.created_by),
      expiresAt:
        row.expires_at === null ? null : new Date(Number(row.expires_at)),
      revokedAt:
        row.revoked_at === null ? null : new Date(Number(row.revoked_at)),
      lastUsedAt:
        row.last_used_at === null ? null : new Date(Number(row.last_used_at)),
      createdAt: new Date(Number(row.created_at)),
    };
  }

  async createWorkspaceToken(
    input: CreateWorkspaceTokenInput
  ): Promise<WorkspaceTokenRecord> {
    return this.withImmediateTransaction(() => {
      const id = randomUUID();
      const nowMs = Date.now();
      const expiresMs = input.expiresAt ? input.expiresAt.getTime() : null;
      this.db
        .prepare(
          `INSERT INTO workspace_tokens (
             id, workspace_id, name, token_prefix, token_hash, role, created_by,
             expires_at, revoked_at, last_used_at, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?)`
        )
        .run(
          id,
          input.workspaceId,
          input.name,
          input.tokenPrefix,
          input.tokenHash,
          input.role,
          input.createdBy,
          expiresMs,
          nowMs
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
    });
  }

  async verifyWorkspaceTokenHash(
    tokenHash: string,
    now: Date = new Date()
  ): Promise<{ token: WorkspaceTokenRecord; workspaceId: string } | null> {
    const nowMs = now.getTime();
    const row = this.db
      .prepare(
        `SELECT * FROM workspace_tokens
         WHERE token_hash = ?
           AND revoked_at IS NULL
           AND (expires_at IS NULL OR expires_at > ?)
         LIMIT 1`
      )
      .get(tokenHash, nowMs) as SqliteRow | undefined;

    if (!row) return null;

    this.db
      .prepare("UPDATE workspace_tokens SET last_used_at = ? WHERE id = ?")
      .run(nowMs, String(row.id));

    const token = this.mapWorkspaceToken({ ...row, last_used_at: nowMs });
    return { token, workspaceId: token.workspaceId };
  }

  async listWorkspaceTokens(
    workspaceId: string
  ): Promise<WorkspaceTokenRecord[]> {
    const rows = this.db
      .prepare(
        `SELECT * FROM workspace_tokens
         WHERE workspace_id = ?
         ORDER BY created_at DESC`
      )
      .all(workspaceId) as SqliteRow[];
    return rows.map((row) => this.mapWorkspaceToken(row));
  }

  async revokeWorkspaceToken(
    workspaceId: string,
    tokenId: string
  ): Promise<boolean> {
    return this.withImmediateTransaction(() => {
      const nowMs = Date.now();
      const result = this.db
        .prepare(
          `UPDATE workspace_tokens
           SET revoked_at = ?
           WHERE workspace_id = ? AND id = ? AND revoked_at IS NULL`
        )
        .run(nowMs, workspaceId, tokenId);
      return Number(result.changes) > 0;
    });
  }
}
