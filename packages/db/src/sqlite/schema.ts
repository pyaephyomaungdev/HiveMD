import {
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const sqliteWorkspaces = sqliteTable(
  "workspaces",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    vaultPath: text("vault_path").notNull(),
    clerkOrgId: text("clerk_org_id"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [uniqueIndex("uq_sqlite_workspaces_slug").on(table.slug)]
);

export const sqliteNodes = sqliteTable(
  "nodes",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull(),
    slug: text("slug").notNull(),
    relPath: text("rel_path").notNull(),
    nodeType: text("node_type").notNull(),
    title: text("title").notNull(),
    contentHash: text("content_hash").notNull(),
    frontmatterJson: text("frontmatter_json").notNull(),
    wordCount: integer("word_count").notNull(),
    mtimeMs: integer("mtime_ms").notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    uniqueIndex("uq_sqlite_nodes_rel_path").on(table.workspaceId, table.relPath),
    uniqueIndex("uq_sqlite_nodes_slug").on(table.workspaceId, table.slug),
  ]
);

export const sqliteEdges = sqliteTable(
  "edges",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull(),
    sourceNodeId: text("source_node_id").notNull(),
    targetNodeId: text("target_node_id").notNull(),
    edgeType: text("edge_type").notNull(),
    contextSnippet: text("context_snippet"),
  },
  (table) => [
    index("idx_sqlite_edges_source").on(table.workspaceId, table.sourceNodeId),
    index("idx_sqlite_edges_target").on(table.workspaceId, table.targetNodeId),
  ]
);

export const sqliteTasks = sqliteTable(
  "tasks",
  {
    id: text("id").notNull(),
    workspaceId: text("workspace_id").notNull(),
    nodeId: text("node_id").notNull(),
    title: text("title").notNull(),
    status: text("status").notNull(),
    complexity: text("complexity").notNull(),
    preferredModel: text("preferred_model"),
    resolvedModel: text("resolved_model"),
    clusterSlug: text("cluster_slug"),
    assignee: text("assignee"),
    claimedAt: integer("claimed_at", { mode: "timestamp_ms" }),
    leaseExpiresAt: integer("lease_expires_at", { mode: "timestamp_ms" }),
    evidenceRequiredJson: text("evidence_required_json").notNull(),
    evidenceJson: text("evidence_json"),
    version: integer("version").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.id] }),
    index("idx_sqlite_tasks_status").on(table.workspaceId, table.status, table.complexity),
  ]
);

export const sqliteTaskDependencies = sqliteTable(
  "task_dependencies",
  {
    workspaceId: text("workspace_id").notNull(),
    taskId: text("task_id").notNull(),
    dependsOnTaskId: text("depends_on_task_id").notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.workspaceId, table.taskId, table.dependsOnTaskId],
    }),
  ]
);

export const sqliteAgentLogs = sqliteTable("agent_logs", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  taskId: text("task_id"),
  agentId: text("agent_id").notNull(),
  model: text("model"),
  action: text("action").notNull(),
  payloadJson: text("payload_json").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

export const sqliteModelCatalog = sqliteTable("model_catalog", {
  modelId: text("model_id").primaryKey(),
  provider: text("provider").notNull(),
  displayName: text("display_name").notNull(),
  inputPricePerM: real("input_price_per_m").notNull(),
  outputPricePerM: real("output_price_per_m").notNull(),
  tier: text("tier").notNull(),
  contextWindow: integer("context_window").notNull(),
  capabilitiesJson: text("capabilities_json").notNull(),
  syncedAt: integer("synced_at", { mode: "timestamp_ms" }).notNull(),
});

export const sqliteWorkspaceTokens = sqliteTable(
  "workspace_tokens",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull(),
    name: text("name").notNull(),
    tokenPrefix: text("token_prefix").notNull(),
    tokenHash: text("token_hash").notNull(),
    role: text("role").notNull(),
    createdBy: text("created_by").notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }),
    revokedAt: integer("revoked_at", { mode: "timestamp_ms" }),
    lastUsedAt: integer("last_used_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    uniqueIndex("uq_sqlite_workspace_tokens_hash").on(table.tokenHash),
    index("idx_sqlite_workspace_tokens_ws").on(table.workspaceId),
  ]
);
