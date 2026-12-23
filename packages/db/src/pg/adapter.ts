import { and, asc, desc, eq, gt, inArray, isNull, notInArray, lte, or, sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import {
  CircularDependencyError,
  assertValidTaskTransition,
  detectDependencyCycle,
  shouldPromoteBacklogTask,
  type EdgeType,
  type NodeType,
  type SubgraphEdge,
  type SubgraphNode,
  type SubgraphResult,
  type TaskComplexity,
  type TaskPullRequestSnapshot,
  type TaskStatus,
} from "@hivemd/core";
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
  HivemdRepository,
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
import { bootstrapPostgresSchema } from "./bootstrap.js";
import * as schema from "./schema.js";

type PgDb = NodePgDatabase<typeof schema>;
type PgTx = Parameters<Parameters<PgDb["transaction"]>[0]>[0];

function mapTask(row: typeof schema.tasks.$inferSelect): TaskRecord {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    nodeId: row.nodeId,
    title: row.title,
    status: row.status as TaskStatus,
    complexity: row.complexity as TaskComplexity,
    preferredModel: row.preferredModel,
    resolvedModel: row.resolvedModel,
    clusterSlug: row.clusterSlug,
    assignee: row.assignee,
    claimedAt: row.claimedAt,
    leaseExpiresAt: row.leaseExpiresAt,
    evidenceRequired: row.evidenceRequired,
    evidence: row.evidence,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapNode(row: typeof schema.nodes.$inferSelect): NodeRecord {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    slug: row.slug,
    relPath: row.relPath,
    nodeType: row.nodeType as NodeType,
    title: row.title,
    contentHash: row.contentHash,
    frontmatter: row.frontmatter,
    wordCount: row.wordCount,
    mtimeMs: row.mtimeMs,
    updatedAt: row.updatedAt,
  };
}

export class PostgresHivemdRepository implements HivemdRepository {
  readonly dialect = "postgres" as const;
  private readonly pool: pg.Pool;
  private readonly db: PgDb;

  constructor(databaseUrl: string) {
    this.pool = new pg.Pool({ connectionString: databaseUrl });
    this.db = drizzle(this.pool, { schema });
  }

  /** Creates missing tables. Call once before using the repository. */
  async initialize(): Promise<void> {
    await bootstrapPostgresSchema(this.pool);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  private async syncDependenciesTx(
    tx: PgTx,
    workspaceId: string,
    taskId: string,
    dependsOnTaskIds: string[]
  ): Promise<void> {
    const normalizedId = taskId.toUpperCase();
    const uniqueDeps = Array.from(
      new Set(dependsOnTaskIds.map((d) => d.trim().toUpperCase()).filter(Boolean))
    );

    if (uniqueDeps.length > 0) {
      const existingRows = await tx
        .select({
          taskId: schema.taskDependencies.taskId,
          dependsOnTaskId: schema.taskDependencies.dependsOnTaskId,
        })
        .from(schema.taskDependencies)
        .where(eq(schema.taskDependencies.workspaceId, workspaceId));

      const map = new Map<string, string[]>();
      for (const r of existingRows) {
        const key = r.taskId.toUpperCase();
        const list = map.get(key) ?? [];
        list.push(r.dependsOnTaskId.toUpperCase());
        map.set(key, list);
      }
      const cycle = detectDependencyCycle(normalizedId, uniqueDeps, map);
      if (cycle) {
        throw new CircularDependencyError(cycle);
      }
    }

    await tx
      .delete(schema.taskDependencies)
      .where(
        and(
          eq(schema.taskDependencies.workspaceId, workspaceId),
          eq(schema.taskDependencies.taskId, normalizedId)
        )
      );

    if (uniqueDeps.length > 0) {
      await tx.insert(schema.taskDependencies).values(
        uniqueDeps.map((dep) => ({
          workspaceId,
          taskId: normalizedId,
          dependsOnTaskId: dep,
        }))
      );
    }
  }

  private async reapExpiredLocksTx(
    tx: PgTx,
    workspaceId: string,
    now: Date
  ): Promise<string[]> {
    const expired = await tx
      .select({ id: schema.tasks.id, assignee: schema.tasks.assignee })
      .from(schema.tasks)
      .where(
        and(
          eq(schema.tasks.workspaceId, workspaceId),
          inArray(schema.tasks.status, ["claimed", "in_progress"]),
          lte(schema.tasks.leaseExpiresAt, now)
        )
      );

    const releasedIds: string[] = [];
    for (const row of expired) {
      await tx
        .update(schema.tasks)
        .set({
          status: "ready",
          assignee: null,
          claimedAt: null,
          leaseExpiresAt: null,
          version: sql`${schema.tasks.version} + 1`,
          updatedAt: now,
        })
        .where(
          and(
            eq(schema.tasks.workspaceId, workspaceId),
            eq(schema.tasks.id, row.id)
          )
        );

      await tx.insert(schema.agentLogs).values({
        workspaceId,
        taskId: row.id,
        agentId: "system",
        action: "lock.expired",
        payload: { previousAssignee: row.assignee ?? null },
      });
      releasedIds.push(row.id);
    }

    return releasedIds;
  }

  async ensureWorkspace(input: {
    slug: string;
    name: string;
    vaultPath: string;
    clerkOrgId?: string | null;
  }): Promise<WorkspaceRecord> {
    const [existing] = await this.db
      .select()
      .from(schema.workspaces)
      .where(eq(schema.workspaces.slug, input.slug))
      .limit(1);

    if (existing) {
      const [updated] = await this.db
        .update(schema.workspaces)
        .set({
          name: input.name,
          vaultPath: input.vaultPath,
          clerkOrgId: input.clerkOrgId ?? existing.clerkOrgId,
        })
        .where(eq(schema.workspaces.id, existing.id))
        .returning();
      return updated!;
    }

    const [created] = await this.db
      .insert(schema.workspaces)
      .values({
        slug: input.slug,
        name: input.name,
        vaultPath: input.vaultPath,
        clerkOrgId: input.clerkOrgId ?? null,
      })
      .returning();
    return created!;
  }

  async getWorkspaceBySlug(slug: string): Promise<WorkspaceRecord | null> {
    const [row] = await this.db
      .select()
      .from(schema.workspaces)
      .where(eq(schema.workspaces.slug, slug))
      .limit(1);
    return row ?? null;
  }

  async upsertNode(input: UpsertNodeInput): Promise<NodeRecord> {
    const [existing] = await this.db
      .select()
      .from(schema.nodes)
      .where(
        and(
          eq(schema.nodes.workspaceId, input.workspaceId),
          or(
            eq(schema.nodes.relPath, input.relPath),
            eq(schema.nodes.slug, input.slug)
          )
        )
      )
      .limit(1);

    if (existing) {
      const [updated] = await this.db
        .update(schema.nodes)
        .set({
          slug: input.slug,
          relPath: input.relPath,
          nodeType: input.nodeType,
          title: input.title,
          contentHash: input.contentHash,
          frontmatter: input.frontmatter,
          wordCount: input.wordCount,
          mtimeMs: input.mtimeMs,
          updatedAt: new Date(),
        })
        .where(eq(schema.nodes.id, existing.id))
        .returning();
      return mapNode(updated!);
    }

    const [created] = await this.db
      .insert(schema.nodes)
      .values({
        workspaceId: input.workspaceId,
        slug: input.slug,
        relPath: input.relPath,
        nodeType: input.nodeType,
        title: input.title,
        contentHash: input.contentHash,
        frontmatter: input.frontmatter,
        wordCount: input.wordCount,
        mtimeMs: input.mtimeMs,
      })
      .returning();
    return mapNode(created!);
  }

  async getNodeBySlug(workspaceId: string, slug: string): Promise<NodeRecord | null> {
    const [row] = await this.db
      .select()
      .from(schema.nodes)
      .where(
        and(
          eq(schema.nodes.workspaceId, workspaceId),
          eq(schema.nodes.slug, slug.toLowerCase())
        )
      )
      .limit(1);
    return row ? mapNode(row) : null;
  }

  async getNodeByRelPath(
    workspaceId: string,
    relPath: string
  ): Promise<NodeRecord | null> {
    const [row] = await this.db
      .select()
      .from(schema.nodes)
      .where(
        and(
          eq(schema.nodes.workspaceId, workspaceId),
          eq(schema.nodes.relPath, relPath)
        )
      )
      .limit(1);
    return row ? mapNode(row) : null;
  }

  async listNodes(workspaceId: string): Promise<NodeRecord[]> {
    const rows = await this.db
      .select()
      .from(schema.nodes)
      .where(eq(schema.nodes.workspaceId, workspaceId))
      .orderBy(asc(schema.nodes.relPath));
    return rows.map(mapNode);
  }

  async deleteNodeByRelPath(workspaceId: string, relPath: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [node] = await tx
        .select({ id: schema.nodes.id })
        .from(schema.nodes)
        .where(
          and(
            eq(schema.nodes.workspaceId, workspaceId),
            eq(schema.nodes.relPath, relPath)
          )
        )
        .limit(1);

      if (node) {
        const linkedTasks = await tx
          .select({ id: schema.tasks.id })
          .from(schema.tasks)
          .where(
            and(
              eq(schema.tasks.workspaceId, workspaceId),
              eq(schema.tasks.nodeId, node.id)
            )
          );

        for (const t of linkedTasks) {
          await tx
            .delete(schema.taskDependencies)
            .where(
              and(
                eq(schema.taskDependencies.workspaceId, workspaceId),
                or(
                  eq(schema.taskDependencies.taskId, t.id),
                  eq(schema.taskDependencies.dependsOnTaskId, t.id)
                )
              )
            );
        }
      }

      await tx
        .delete(schema.nodes)
        .where(
          and(
            eq(schema.nodes.workspaceId, workspaceId),
            eq(schema.nodes.relPath, relPath)
          )
        );
    });
  }

  async replaceNodeEdges(input: SyncNodeEdgesInput): Promise<EdgeRecord[]> {
    return this.db.transaction(async (tx) => {
      await tx
        .delete(schema.edges)
        .where(
          and(
            eq(schema.edges.workspaceId, input.workspaceId),
            eq(schema.edges.sourceNodeId, input.sourceNodeId)
          )
        );

      const inserted: EdgeRecord[] = [];
      const seen = new Set<string>();

      for (const edge of input.edges) {
        const targetSlug = edge.targetSlug.toLowerCase();
        const dedupeKey = `${targetSlug}:${edge.edgeType}`;
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);

        let [target] = await tx
          .select({ id: schema.nodes.id })
          .from(schema.nodes)
          .where(
            and(
              eq(schema.nodes.workspaceId, input.workspaceId),
              eq(schema.nodes.slug, targetSlug)
            )
          )
          .limit(1);

        if (!target) {
          const [phantom] = await tx
            .insert(schema.nodes)
            .values({
              workspaceId: input.workspaceId,
              slug: targetSlug,
              relPath: `__phantom__/${targetSlug}`,
              nodeType: "phantom",
              title: targetSlug,
              contentHash: "phantom",
              frontmatter: {},
              wordCount: 0,
              mtimeMs: 0,
            })
            .returning({ id: schema.nodes.id });
          target = phantom!;
        }

        const [createdEdge] = await tx
          .insert(schema.edges)
          .values({
            workspaceId: input.workspaceId,
            sourceNodeId: input.sourceNodeId,
            targetNodeId: target.id,
            edgeType: edge.edgeType,
            contextSnippet: edge.contextSnippet ?? null,
          })
          .returning();

        inserted.push({
          id: createdEdge!.id,
          workspaceId: createdEdge!.workspaceId,
          sourceNodeId: createdEdge!.sourceNodeId,
          targetNodeId: createdEdge!.targetNodeId,
          edgeType: createdEdge!.edgeType as EdgeType,
          contextSnippet: createdEdge!.contextSnippet,
        });
      }

      return inserted;
    });
  }

  async listEdges(workspaceId: string): Promise<EdgeRecord[]> {
    const rows = await this.db
      .select()
      .from(schema.edges)
      .where(eq(schema.edges.workspaceId, workspaceId));
    return rows.map((e) => ({
      id: e.id,
      workspaceId: e.workspaceId,
      sourceNodeId: e.sourceNodeId,
      targetNodeId: e.targetNodeId,
      edgeType: e.edgeType as EdgeType,
      contextSnippet: e.contextSnippet,
    }));
  }

  async getSubgraph(
    workspaceId: string,
    rootSlug: string,
    depth: 1 | 2 = 1,
    maxNodes = 40
  ): Promise<SubgraphResult> {
    const [root] = await this.db
      .select()
      .from(schema.nodes)
      .where(
        and(
          eq(schema.nodes.workspaceId, workspaceId),
          eq(schema.nodes.slug, rootSlug.toLowerCase())
        )
      )
      .limit(1);

    if (!root) {
      return { rootNodeId: "", depth, nodes: [], edges: [] };
    }

    const res = await this.pool.query<{
      id: string;
      slug: string;
      rel_path: string;
      node_type: string;
      title: string;
      min_depth: number;
    }>(
      `WITH RECURSIVE traverse(node_id, depth) AS (
         SELECT $1::uuid, 0
         UNION ALL
         SELECT CASE
                  WHEN e.source_node_id = t.node_id THEN e.target_node_id
                  ELSE e.source_node_id
                END AS node_id,
                t.depth + 1 AS depth
         FROM traverse t
         JOIN edges e
           ON e.workspace_id = $2::uuid
          AND (e.source_node_id = t.node_id OR e.target_node_id = t.node_id)
         WHERE t.depth < $3
       ),
       ranked AS (
         SELECT node_id, MIN(depth) AS min_depth
         FROM traverse
         GROUP BY node_id
         ORDER BY min_depth ASC
         LIMIT $4
       )
       SELECT n.id, n.slug, n.rel_path, n.node_type, n.title, r.min_depth
       FROM ranked r
       JOIN nodes n ON n.id = r.node_id
       ORDER BY r.min_depth ASC, n.rel_path ASC`,
      [root.id, workspaceId, depth, maxNodes]
    );

    const subgraphNodes: SubgraphNode[] = res.rows.map((r) => ({
      id: r.id,
      slug: r.slug,
      relPath: r.rel_path,
      nodeType: r.node_type as NodeType,
      title: r.title,
      depth: Number(r.min_depth),
    }));

    const nodeIds = subgraphNodes.map((n) => n.id);
    if (nodeIds.length === 0) {
      return { rootNodeId: root.id, depth, nodes: [], edges: [] };
    }

    const edgeRows = await this.db
      .select()
      .from(schema.edges)
      .where(
        and(
          eq(schema.edges.workspaceId, workspaceId),
          inArray(schema.edges.sourceNodeId, nodeIds),
          inArray(schema.edges.targetNodeId, nodeIds)
        )
      );

    const subgraphEdges: SubgraphEdge[] = edgeRows.map((e) => ({
      sourceNodeId: e.sourceNodeId,
      targetNodeId: e.targetNodeId,
      edgeType: e.edgeType as EdgeType,
      contextSnippet: e.contextSnippet,
    }));

    return {
      rootNodeId: root.id,
      depth,
      nodes: subgraphNodes,
      edges: subgraphEdges,
    };
  }

  async nextTaskId(workspaceId: string): Promise<string> {
    const rows = await this.db
      .select({ id: schema.tasks.id })
      .from(schema.tasks)
      .where(eq(schema.tasks.workspaceId, workspaceId));

    let maxNum = 0;
    for (const r of rows) {
      const match = r.id.match(/^TASK-(\d+)$/i);
      if (match?.[1]) {
        const num = Number.parseInt(match[1], 10);
        if (num > maxNum) maxNum = num;
      }
    }
    return `TASK-${String(maxNum + 1).padStart(3, "0")}`;
  }

  async createTask(input: CreateTaskInput): Promise<TaskRecord> {
    return this.db.transaction(async (tx) => {
      const taskId = (input.id ?? (await this.nextTaskId(input.workspaceId))).toUpperCase();
      const deps = Array.from(
        new Set((input.dependsOnTaskIds ?? []).map((d) => d.toUpperCase()))
      );
      await this.syncDependenciesTx(tx, input.workspaceId, taskId, deps);

      let initialStatus: TaskStatus = input.status ?? (deps.length > 0 ? "backlog" : "ready");
      if (initialStatus === "backlog" && deps.length > 0) {
        const depRows = await tx
          .select({ status: schema.tasks.status })
          .from(schema.tasks)
          .where(
            and(
              eq(schema.tasks.workspaceId, input.workspaceId),
              inArray(
                schema.tasks.id,
                deps.map((d) => d.toUpperCase())
              )
            )
          );
        if (
          depRows.length === deps.length &&
          shouldPromoteBacklogTask(
            "backlog",
            depRows.map((r) => r.status as TaskStatus)
          )
        ) {
          initialStatus = "ready";
        }
      }

      const [created] = await tx
        .insert(schema.tasks)
        .values({
          id: taskId,
          workspaceId: input.workspaceId,
          nodeId: input.nodeId,
          title: input.title,
          status: initialStatus,
          complexity: input.complexity,
          preferredModel: input.preferredModel ?? null,
          clusterSlug: input.clusterSlug ?? null,
          evidenceRequired: input.evidenceRequired ?? ["git_commit", "test_output"],
        })
        .returning();

      await tx.insert(schema.agentLogs).values({
        workspaceId: input.workspaceId,
        taskId,
        agentId: "system",
        action: "task.created",
        payload: { status: initialStatus, complexity: input.complexity },
      });

      return mapTask(created!);
    });
  }

  async upsertTaskFromMarkdown(
    input: UpsertTaskFromMarkdownInput
  ): Promise<TaskRecord> {
    return this.db.transaction(async (tx) => {
      const taskId = input.id.toUpperCase();
      await this.syncDependenciesTx(
        tx,
        input.workspaceId,
        taskId,
        input.dependsOnTaskIds
      );

      const [existing] = await tx
        .select()
        .from(schema.tasks)
        .where(
          and(
            eq(schema.tasks.workspaceId, input.workspaceId),
            eq(schema.tasks.id, taskId)
          )
        )
        .limit(1);

      if (existing) {
        const [updated] = await tx
          .update(schema.tasks)
          .set({
            nodeId: input.nodeId,
            title: input.title,
            status: input.status,
            complexity: input.complexity,
            preferredModel: input.preferredModel,
            resolvedModel: input.resolvedModel,
            clusterSlug: input.clusterSlug,
            assignee: input.assignee,
            evidenceRequired: input.evidenceRequired,
            version: sql`${schema.tasks.version} + 1`,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(schema.tasks.workspaceId, input.workspaceId),
              eq(schema.tasks.id, taskId)
            )
          )
          .returning();
        return mapTask(updated!);
      }

      const [created] = await tx
        .insert(schema.tasks)
        .values({
          id: taskId,
          workspaceId: input.workspaceId,
          nodeId: input.nodeId,
          title: input.title,
          status: input.status,
          complexity: input.complexity,
          preferredModel: input.preferredModel,
          resolvedModel: input.resolvedModel,
          clusterSlug: input.clusterSlug,
          assignee: input.assignee,
          evidenceRequired: input.evidenceRequired,
        })
        .returning();
      return mapTask(created!);
    });
  }

  async getTask(workspaceId: string, taskId: string): Promise<TaskRecord | null> {
    const [row] = await this.db
      .select()
      .from(schema.tasks)
      .where(
        and(
          eq(schema.tasks.workspaceId, workspaceId),
          eq(schema.tasks.id, taskId.toUpperCase())
        )
      )
      .limit(1);
    return row ? mapTask(row) : null;
  }

  async listTasks(
    workspaceId: string,
    filter: ListTasksFilter = {}
  ): Promise<TaskRecord[]> {
    const conditions = [eq(schema.tasks.workspaceId, workspaceId)];
    if (filter.status) conditions.push(eq(schema.tasks.status, filter.status));
    if (filter.complexity) {
      conditions.push(eq(schema.tasks.complexity, filter.complexity));
    }
    if (filter.clusterSlug) {
      conditions.push(eq(schema.tasks.clusterSlug, filter.clusterSlug));
    }
    if (filter.assignee) conditions.push(eq(schema.tasks.assignee, filter.assignee));

    const rows = await this.db
      .select()
      .from(schema.tasks)
      .where(and(...conditions))
      .orderBy(asc(schema.tasks.createdAt), asc(schema.tasks.id));
    return rows.map(mapTask);
  }

  async getTaskDependencies(
    workspaceId: string,
    taskId: string
  ): Promise<string[]> {
    const rows = await this.db
      .select({ dependsOnTaskId: schema.taskDependencies.dependsOnTaskId })
      .from(schema.taskDependencies)
      .where(
        and(
          eq(schema.taskDependencies.workspaceId, workspaceId),
          eq(schema.taskDependencies.taskId, taskId.toUpperCase())
        )
      )
      .orderBy(asc(schema.taskDependencies.dependsOnTaskId));
    return rows.map((r) => r.dependsOnTaskId);
  }

  async claimNextTask(input: ClaimNextTaskInput): Promise<TaskRecord | null> {
    return this.db.transaction(async (tx) => {
      if (input.scopeSnapshot) {
        // Different task rows can overlap. Serialize scoped claims in this
        // workspace before reading their holders in a fresh statement.
        await tx
          .select({ id: schema.workspaces.id })
          .from(schema.workspaces)
          .where(eq(schema.workspaces.id, input.workspaceId))
          .for("no key update");
      }
      const now = new Date();
      await this.reapExpiredLocksTx(tx, input.workspaceId, now);

      const complexities =
        input.allowedComplexities && input.allowedComplexities.length > 0
          ? input.allowedComplexities
          : (["low", "medium", "high"] as TaskComplexity[]);

      const conditions = [
        eq(schema.tasks.workspaceId, input.workspaceId),
        eq(schema.tasks.status, "ready"),
        inArray(schema.tasks.complexity, complexities),
        sql`NOT EXISTS (
          SELECT 1 FROM task_dependencies td
          LEFT JOIN tasks dep
            ON dep.workspace_id = td.workspace_id AND dep.id = td.depends_on_task_id
          WHERE td.workspace_id = ${schema.tasks.workspaceId}
            AND td.task_id = ${schema.tasks.id}
            AND COALESCE(dep.status, 'backlog') != 'done'
        )`,
      ];
      if (input.clusterSlug) {
        conditions.push(eq(schema.tasks.clusterSlug, input.clusterSlug));
      }
      if (input.taskId) {
        conditions.push(eq(schema.tasks.id, input.taskId.toUpperCase()));
      }
      const excluded = (input.excludeTaskIds ?? []).map((id) => id.toUpperCase());
      if (excluded.length > 0) {
        conditions.push(notInArray(schema.tasks.id, excluded));
      }
      const scopeCondition = input.scopeSnapshot && sql`EXISTS (
        SELECT 1 FROM (SELECT ${JSON.stringify(input.scopeSnapshot)}::jsonb AS snapshot) AS guard
        JOIN nodes AS candidate_node ON candidate_node.id = ${schema.tasks.nodeId}
        WHERE guard.snapshot -> 'blocked' -> ${schema.tasks.id} IS NULL
          AND guard.snapshot -> 'tasks' ->> ${schema.tasks.id} = candidate_node.id::text
          AND guard.snapshot -> 'nodes' -> candidate_node.id::text ->> 'type' = candidate_node.node_type
          AND guard.snapshot -> 'nodes' -> candidate_node.id::text -> 'scope'
              = COALESCE(candidate_node.frontmatter -> 'scope', 'null'::jsonb)
          AND NOT EXISTS (
            SELECT 1 FROM tasks AS holder
            JOIN nodes AS holder_node ON holder_node.id = holder.node_id
            WHERE holder.workspace_id = ${schema.tasks.workspaceId}
              AND holder.status IN ('claimed', 'in_progress')
              AND (holder.lease_expires_at IS NULL OR holder.lease_expires_at > ${now.toISOString()}::timestamptz)
              AND (
                (guard.snapshot -> 'active' ->> holder.id) IS DISTINCT FROM holder.node_id::text
                OR (guard.snapshot -> 'nodes' -> holder_node.id::text ->> 'type')
                   IS DISTINCT FROM holder_node.node_type
                OR (guard.snapshot -> 'nodes' -> holder_node.id::text -> 'scope')
                   IS DISTINCT FROM COALESCE(holder_node.frontmatter -> 'scope', 'null'::jsonb)
              )
          )
      )`;
      if (scopeCondition) conditions.push(scopeCondition);

      const [candidate] = await tx
        .select()
        .from(schema.tasks)
        .where(and(...conditions))
        .orderBy(asc(schema.tasks.createdAt), asc(schema.tasks.id))
        .limit(1)
        .for("update", { skipLocked: true });

      if (!candidate) return null;

      const leaseExpiresAt = new Date(
        now.getTime() + (input.leaseTtlMinutes ?? 30) * 60_000
      );

      const [claimed] = await tx
        .update(schema.tasks)
        .set({
          status: "claimed",
          assignee: input.agentId,
          resolvedModel: input.preserveResolvedModel
            ? schema.tasks.resolvedModel
            : input.resolvedModel ?? null,
          claimedAt: now,
          leaseExpiresAt,
          version: sql`${schema.tasks.version} + 1`,
          updatedAt: now,
        })
        .where(
          and(
            eq(schema.tasks.workspaceId, input.workspaceId),
            eq(schema.tasks.id, candidate.id),
            scopeCondition
          )
        )
        .returning();
      if (!claimed) return null;

      await tx.insert(schema.agentLogs).values({
        workspaceId: input.workspaceId,
        taskId: candidate.id,
        agentId: input.agentId,
        model: input.resolvedModel ?? null,
        action: "task.claimed",
        payload: { leaseExpiresAt: leaseExpiresAt.toISOString() },
      });

      return mapTask(claimed);
    }, { isolationLevel: "read committed" });
  }

  async updateTaskResolvedModel(
    workspaceId: string,
    taskId: string,
    resolvedModel: string | null
  ): Promise<void> {
    await this.db
      .update(schema.tasks)
      .set({ resolvedModel, updatedAt: new Date() })
      .where(
        and(
          eq(schema.tasks.workspaceId, workspaceId),
          eq(schema.tasks.id, taskId.toUpperCase())
        )
      );
  }

  async handoffTask(input: HandoffTaskInput): Promise<TaskRecord> {
    return this.db.transaction(async (tx) => {
      const taskId = input.taskId.toUpperCase();
      const [existing] = await tx
        .select()
        .from(schema.tasks)
        .where(
          and(
            eq(schema.tasks.workspaceId, input.workspaceId),
            eq(schema.tasks.id, taskId)
          )
        )
        .limit(1)
        .for("update");

      if (!existing) throw new Error(`Task not found: ${taskId}`);
      if (input.leaseClaimedAt) {
        assertCurrentTaskLease(mapTask(existing), input.agentId, input.leaseClaimedAt, Date.now());
      }
      const targetStatus = input.targetStatus ?? "ready";
      assertValidTaskTransition(existing.status as TaskStatus, targetStatus);

      if (!input.force) {
        if (existing.assignee && existing.assignee !== input.agentId) {
          throw new Error(
            `Task ${taskId} is currently leased by "${existing.assignee}" (cannot be handed off by "${input.agentId}")`
          );
        }
        if (existing.leaseExpiresAt && existing.leaseExpiresAt.getTime() < Date.now()) {
          throw new Error(`Lease expired for task ${taskId}`);
        }
      }

      const nextComplexity =
        input.nextComplexity ?? (existing.complexity as TaskComplexity);

      const [updated] = await tx
        .update(schema.tasks)
        .set({
          status: targetStatus,
          complexity: nextComplexity,
          assignee: null,
          claimedAt: null,
          leaseExpiresAt: null,
          version: sql`${schema.tasks.version} + 1`,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(schema.tasks.workspaceId, input.workspaceId),
            eq(schema.tasks.id, taskId)
          )
        )
        .returning();

      await tx.insert(schema.agentLogs).values({
        workspaceId: input.workspaceId,
        taskId,
        agentId: input.agentId,
        action: "task.handed_off",
        payload: {
          fromStatus: existing.status,
          toStatus: targetStatus,
          nextComplexity,
          notes: input.notes,
        },
      });

      return mapTask(updated!);
    });
  }

  async completeTask(input: CompleteTaskInput): Promise<CompleteTaskResult> {
    return this.db.transaction(async (tx) => {
      const now = new Date();
      const taskId = input.taskId.toUpperCase();
      const [existing] = await tx
        .select()
        .from(schema.tasks)
        .where(
          and(
            eq(schema.tasks.workspaceId, input.workspaceId),
            eq(schema.tasks.id, taskId)
          )
        )
        .limit(1);

      if (!existing) throw new Error(`Task not found: ${taskId}`);
      assertValidTaskTransition(existing.status as TaskStatus, "done");

      if (!input.force) {
        if (existing.assignee && existing.assignee !== input.agentId) {
          throw new Error(
            `Task ${taskId} is currently leased by "${existing.assignee}" (cannot be completed by "${input.agentId}")`
          );
        }
        if (existing.leaseExpiresAt && existing.leaseExpiresAt.getTime() < now.getTime()) {
          throw new Error(`Lease expired for task ${taskId}`);
        }
      }

      const [completed] = await tx
        .update(schema.tasks)
        .set({
          status: "done",
          assignee: input.agentId,
          resolvedModel: input.resolvedModel ?? existing.resolvedModel,
          leaseExpiresAt: null,
          evidence: input.evidence,
          version: sql`${schema.tasks.version} + 1`,
          updatedAt: now,
        })
        .where(
          and(
            eq(schema.tasks.workspaceId, input.workspaceId),
            eq(schema.tasks.id, taskId)
          )
        )
        .returning();

      await tx.insert(schema.agentLogs).values({
        workspaceId: input.workspaceId,
        taskId,
        agentId: input.agentId,
        model: input.resolvedModel ?? null,
        action: "task.completed",
        payload: {
          commitSha: input.evidence.git_commit?.commitSha ?? null,
          testSummary: input.evidence.test_output?.summary ?? null,
        },
      });

      const depEdges = await tx
        .select({ taskId: schema.taskDependencies.taskId })
        .from(schema.taskDependencies)
        .where(
          and(
            eq(schema.taskDependencies.workspaceId, input.workspaceId),
            eq(schema.taskDependencies.dependsOnTaskId, taskId)
          )
        );

      const unlockedTaskIds: string[] = [];
      for (const edge of depEdges) {
        const [depTask] = await tx
          .select()
          .from(schema.tasks)
          .where(
            and(
              eq(schema.tasks.workspaceId, input.workspaceId),
              eq(schema.tasks.id, edge.taskId),
              eq(schema.tasks.status, "backlog")
            )
          )
          .limit(1);

        if (!depTask) continue;

        const requiredDeps = await tx
          .select({ dependsOnTaskId: schema.taskDependencies.dependsOnTaskId })
          .from(schema.taskDependencies)
          .where(
            and(
              eq(schema.taskDependencies.workspaceId, input.workspaceId),
              eq(schema.taskDependencies.taskId, depTask.id)
            )
          );

        const depTaskRows = await tx
          .select({ status: schema.tasks.status })
          .from(schema.tasks)
          .where(
            and(
              eq(schema.tasks.workspaceId, input.workspaceId),
              inArray(
                schema.tasks.id,
                requiredDeps.map((d) => d.dependsOnTaskId)
              )
            )
          );

        if (
          depTaskRows.length === requiredDeps.length &&
          shouldPromoteBacklogTask(
            "backlog",
            depTaskRows.map((r) => r.status as TaskStatus)
          )
        ) {
          await tx
            .update(schema.tasks)
            .set({
              status: "ready",
              version: sql`${schema.tasks.version} + 1`,
              updatedAt: now,
            })
            .where(
              and(
                eq(schema.tasks.workspaceId, input.workspaceId),
                eq(schema.tasks.id, depTask.id)
              )
            );
          await tx.insert(schema.agentLogs).values({
            workspaceId: input.workspaceId,
            taskId: depTask.id,
            agentId: "system",
            action: "task.unlocked",
            payload: { unlockedBy: taskId },
          });
          unlockedTaskIds.push(depTask.id);
        }
      }

      return {
        task: mapTask(completed!),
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
    return this.db.transaction(async (tx) => {
      const normalizedId = taskId.toUpperCase();
      const [existing] = await tx
        .select()
        .from(schema.tasks)
        .where(
          and(
            eq(schema.tasks.workspaceId, workspaceId),
            eq(schema.tasks.id, normalizedId)
          )
        )
        .limit(1)
        .for("update");

      if (!existing) throw new Error(`Task not found: ${normalizedId}`);
      if (expectedVersion !== undefined && existing.version !== expectedVersion) {
        throw new Error(`Concurrent modification on task ${normalizedId}`);
      }
      assertValidTaskTransition(existing.status as TaskStatus, "ready");

      const [updated] = await tx
        .update(schema.tasks)
        .set({
          status: "ready",
          assignee: null,
          claimedAt: null,
          leaseExpiresAt: null,
          version: sql`${schema.tasks.version} + 1`,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(schema.tasks.workspaceId, workspaceId),
            eq(schema.tasks.id, normalizedId)
          )
        )
        .returning();

      await tx.insert(schema.agentLogs).values({
        workspaceId,
        taskId: normalizedId,
        agentId: actorId,
        action: "lock.released",
        payload: { previousAssignee: existing.assignee ?? null },
      });

      return mapTask(updated!);
    });
  }

  async renewLease(input: {
    workspaceId: string;
    taskId: string;
    agentId: string;
    leaseTtlMinutes: number;
  }): Promise<TaskRecord> {
    return this.db.transaction(async (tx) => {
      const normalizedId = input.taskId.toUpperCase();
      const [existing] = await tx
        .select()
        .from(schema.tasks)
        .where(
          and(
            eq(schema.tasks.workspaceId, input.workspaceId),
            eq(schema.tasks.id, normalizedId)
          )
        )
        .limit(1);
      if (!existing) throw new Error(`Task not found: ${normalizedId}`);
      const now = new Date();
      assertRenewableLease(mapTask(existing), input.agentId, now.getTime());
      const leaseExpiresAt = new Date(
        now.getTime() + input.leaseTtlMinutes * 60_000
      );
      const [updated] = await tx
        .update(schema.tasks)
        .set({
          leaseExpiresAt,
          version: sql`${schema.tasks.version} + 1`,
          updatedAt: now,
        })
        .where(
          and(
            eq(schema.tasks.workspaceId, input.workspaceId),
            eq(schema.tasks.id, normalizedId)
          )
        )
        .returning();
      await tx.insert(schema.agentLogs).values({
        workspaceId: input.workspaceId,
        taskId: normalizedId,
        agentId: input.agentId,
        action: "lease.renewed",
        payload: { leaseExpiresAt: leaseExpiresAt.toISOString() },
      });
      return mapTask(updated!);
    });
  }

  async reapExpiredLocks(workspaceId: string, now = new Date()): Promise<string[]> {
    return this.db.transaction((tx) =>
      this.reapExpiredLocksTx(tx, workspaceId, now)
    );
  }

  async appendLog(input: AppendLogInput): Promise<AgentLogRecord> {
    const sanitizedPayload = sanitizeLogPayload(input.payload);
    const insert = async (db: Pick<PgDb, "insert">) => {
      const [created] = await db
        .insert(schema.agentLogs)
        .values({
          workspaceId: input.workspaceId,
          taskId: input.taskId ?? null,
          agentId: input.agentId,
          model: input.model ?? null,
          action: input.action,
          payload: sanitizedPayload,
        })
        .returning();
      return created!;
    };
    const claimedAt = input.leaseClaimedAt;
    if (!claimedAt) return insert(this.db);

    return this.db.transaction(async (tx) => {
      const [task] = await tx.select().from(schema.tasks)
        .where(and(eq(schema.tasks.workspaceId, input.workspaceId), eq(schema.tasks.id, input.taskId ?? "")))
        .for("update");
      if (!task) throw new Error(`Task not found: ${input.taskId}`);
      assertCurrentTaskLease(mapTask(task), input.agentId, claimedAt, Date.now());
      return insert(tx);
    });
  }

  async savePullRequestSnapshot(workspaceId: string, linkId: string, snapshot: TaskPullRequestSnapshot): Promise<void> {
    await this.db.update(schema.agentLogs)
      .set({ payload: sql`jsonb_set(
        jsonb_set(${schema.agentLogs.payload}, '{history}',
          COALESCE(${schema.agentLogs.payload}->'history', '[]'::jsonb) ||
          CASE WHEN ((${schema.agentLogs.payload}->'snapshot') - 'checkedAt'::text) IS DISTINCT FROM (${JSON.stringify(snapshot)}::jsonb - 'checkedAt'::text)
            THEN jsonb_build_array(${JSON.stringify(snapshot)}::jsonb) ELSE '[]'::jsonb END),
        '{snapshot}', ${JSON.stringify(snapshot)}::jsonb)` })
      .where(and(
        eq(schema.agentLogs.workspaceId, workspaceId),
        eq(schema.agentLogs.id, linkId),
        eq(schema.agentLogs.action, "task.pull_request_linked"),
        sql`COALESCE(${schema.agentLogs.payload}->'snapshot'->>'checkedAt', '') <= ${snapshot.checkedAt}`,
      ));
  }

  async listLatestTaskLogs(workspaceId: string, taskIds: string[], actions: string[]): Promise<AgentLogRecord[]> {
    if (!taskIds.length || !actions.length) return [];
    return this.db.selectDistinctOn([schema.agentLogs.taskId])
      .from(schema.agentLogs)
      .where(and(
        eq(schema.agentLogs.workspaceId, workspaceId),
        inArray(schema.agentLogs.taskId, taskIds),
        inArray(schema.agentLogs.action, actions)
      ))
      .orderBy(
        schema.agentLogs.taskId,
        desc(schema.agentLogs.createdAt),
        sql`CASE WHEN ${schema.agentLogs.action} = 'lock.expired' THEN 1 ELSE 0 END`,
        desc(schema.agentLogs.id)
      );
  }

  async listLogs(
    workspaceId: string,
    options: ListLogsOptions = {}
  ): Promise<AgentLogRecord[]> {
    const conditions = [eq(schema.agentLogs.workspaceId, workspaceId)];
    if (options.taskId) {
      conditions.push(eq(schema.agentLogs.taskId, options.taskId.toUpperCase()));
    }
    if (options.agentId) {
      conditions.push(eq(schema.agentLogs.agentId, options.agentId));
    }

    if (options.action) conditions.push(eq(schema.agentLogs.action, options.action));
    if (options.id) conditions.push(eq(schema.agentLogs.id, options.id));

    const limit = Math.min(Math.max(options.limit ?? 100, 1), 500);
    const rows = await this.db
      .select()
      .from(schema.agentLogs)
      .where(and(...conditions))
      .orderBy(desc(schema.agentLogs.createdAt))
      .limit(limit);

    return rows.map((r) => ({
      id: r.id,
      workspaceId: r.workspaceId,
      taskId: r.taskId,
      agentId: r.agentId,
      model: r.model,
      action: r.action,
      payload: r.payload,
      createdAt: r.createdAt,
    }));
  }

  async upsertModelCatalog(
    models: Omit<ModelCatalogRecord, "syncedAt">[]
  ): Promise<void> {
    const now = new Date();
    for (const m of models) {
      await this.db
        .insert(schema.modelCatalog)
        .values({
          modelId: m.modelId,
          provider: m.provider,
          displayName: m.displayName,
          inputPricePerM: m.inputPricePerM,
          outputPricePerM: m.outputPricePerM,
          tier: m.tier,
          contextWindow: m.contextWindow,
          capabilities: m.capabilities,
          syncedAt: now,
        })
        .onConflictDoUpdate({
          target: schema.modelCatalog.modelId,
          set: {
            provider: m.provider,
            displayName: m.displayName,
            inputPricePerM: m.inputPricePerM,
            outputPricePerM: m.outputPricePerM,
            tier: m.tier,
            contextWindow: m.contextWindow,
            capabilities: m.capabilities,
            syncedAt: now,
          },
        });
    }
  }

  async listModelCatalog(): Promise<ModelCatalogRecord[]> {
    const rows = await this.db
      .select()
      .from(schema.modelCatalog)
      .orderBy(asc(schema.modelCatalog.inputPricePerM));

    return rows.map((r) => ({
      modelId: r.modelId,
      provider: r.provider,
      displayName: r.displayName,
      inputPricePerM: r.inputPricePerM,
      outputPricePerM: r.outputPricePerM,
      tier: r.tier as TaskComplexity,
      contextWindow: r.contextWindow,
      capabilities: r.capabilities,
      syncedAt: r.syncedAt,
    }));
  }

  private workspaceTokensTableReady: Promise<void> | null = null;

  private async ensureWorkspaceTokensTable(): Promise<void> {
    if (!this.workspaceTokensTableReady) {
      this.workspaceTokensTableReady = this.pool
        .query(`
          CREATE TABLE IF NOT EXISTS workspace_tokens (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
            name text NOT NULL,
            token_prefix text NOT NULL,
            token_hash text NOT NULL UNIQUE,
            role text NOT NULL,
            created_by text NOT NULL,
            expires_at timestamptz,
            revoked_at timestamptz,
            last_used_at timestamptz,
            created_at timestamptz NOT NULL DEFAULT now()
          );
          CREATE INDEX IF NOT EXISTS idx_workspace_tokens_ws ON workspace_tokens(workspace_id);
        `)
        .then(() => undefined)
        .catch((err) => {
          this.workspaceTokensTableReady = null;
          throw err;
        });
    }
    await this.workspaceTokensTableReady;
  }

  private mapWorkspaceToken(
    row: typeof schema.workspaceTokens.$inferSelect
  ): WorkspaceTokenRecord {
    return {
      id: row.id,
      workspaceId: row.workspaceId,
      name: row.name,
      tokenPrefix: row.tokenPrefix,
      role: row.role as WorkspaceRole,
      createdBy: row.createdBy,
      expiresAt: row.expiresAt,
      revokedAt: row.revokedAt,
      lastUsedAt: row.lastUsedAt,
      createdAt: row.createdAt,
    };
  }

  async createWorkspaceToken(
    input: CreateWorkspaceTokenInput
  ): Promise<WorkspaceTokenRecord> {
    await this.ensureWorkspaceTokensTable();
    const [created] = await this.db
      .insert(schema.workspaceTokens)
      .values({
        workspaceId: input.workspaceId,
        name: input.name,
        tokenPrefix: input.tokenPrefix,
        tokenHash: input.tokenHash,
        role: input.role,
        createdBy: input.createdBy,
        expiresAt: input.expiresAt ?? null,
      })
      .returning();
    return this.mapWorkspaceToken(created!);
  }

  async verifyWorkspaceTokenHash(
    tokenHash: string,
    now: Date = new Date()
  ): Promise<{ token: WorkspaceTokenRecord; workspaceId: string } | null> {
    await this.ensureWorkspaceTokensTable();
    const [row] = await this.db
      .select()
      .from(schema.workspaceTokens)
      .where(
        and(
          eq(schema.workspaceTokens.tokenHash, tokenHash),
          isNull(schema.workspaceTokens.revokedAt),
          or(
            isNull(schema.workspaceTokens.expiresAt),
            gt(schema.workspaceTokens.expiresAt, now)
          )
        )
      )
      .limit(1);

    if (!row) return null;

    await this.db
      .update(schema.workspaceTokens)
      .set({ lastUsedAt: now })
      .where(eq(schema.workspaceTokens.id, row.id));

    const token = this.mapWorkspaceToken({ ...row, lastUsedAt: now });
    return { token, workspaceId: token.workspaceId };
  }

  async listWorkspaceTokens(
    workspaceId: string
  ): Promise<WorkspaceTokenRecord[]> {
    await this.ensureWorkspaceTokensTable();
    const rows = await this.db
      .select()
      .from(schema.workspaceTokens)
      .where(eq(schema.workspaceTokens.workspaceId, workspaceId))
      .orderBy(desc(schema.workspaceTokens.createdAt));
    return rows.map((r) => this.mapWorkspaceToken(r));
  }

  async revokeWorkspaceToken(
    workspaceId: string,
    tokenId: string
  ): Promise<boolean> {
    await this.ensureWorkspaceTokensTable();
    const updated = await this.db
      .update(schema.workspaceTokens)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(schema.workspaceTokens.workspaceId, workspaceId),
          eq(schema.workspaceTokens.id, tokenId),
          isNull(schema.workspaceTokens.revokedAt)
        )
      )
      .returning({ id: schema.workspaceTokens.id });
    return updated.length > 0;
  }
}
