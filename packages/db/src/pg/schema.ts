import {
  bigint,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { EvidencePayload, EvidenceRequirement } from "@hivemark/core";

export const workspaces = pgTable(
  "workspaces",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    vaultPath: text("vault_path").notNull(),
    clerkOrgId: text("clerk_org_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex("uq_workspaces_slug").on(table.slug)]
);

export const nodes = pgTable(
  "nodes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    relPath: text("rel_path").notNull(),
    nodeType: text("node_type").notNull(),
    title: text("title").notNull(),
    contentHash: text("content_hash").notNull(),
    frontmatter: jsonb("frontmatter").$type<Record<string, unknown>>().default({}).notNull(),
    wordCount: integer("word_count").default(0).notNull(),
    mtimeMs: bigint("mtime_ms", { mode: "number" }).default(0).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("uq_nodes_workspace_rel_path").on(table.workspaceId, table.relPath),
    uniqueIndex("uq_nodes_workspace_slug").on(table.workspaceId, table.slug),
    index("idx_nodes_workspace_type").on(table.workspaceId, table.nodeType),
  ]
);

export const edges = pgTable(
  "edges",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    sourceNodeId: uuid("source_node_id")
      .notNull()
      .references(() => nodes.id, { onDelete: "cascade" }),
    targetNodeId: uuid("target_node_id")
      .notNull()
      .references(() => nodes.id, { onDelete: "cascade" }),
    edgeType: text("edge_type").notNull(),
    contextSnippet: text("context_snippet"),
  },
  (table) => [
    index("idx_edges_workspace_source").on(table.workspaceId, table.sourceNodeId),
    index("idx_edges_workspace_target").on(table.workspaceId, table.targetNodeId),
  ]
);

export const tasks = pgTable(
  "tasks",
  {
    id: text("id").notNull(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    nodeId: uuid("node_id")
      .notNull()
      .references(() => nodes.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    status: text("status").notNull(),
    complexity: text("complexity").notNull(),
    preferredModel: text("preferred_model"),
    resolvedModel: text("resolved_model"),
    clusterSlug: text("cluster_slug"),
    assignee: text("assignee"),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    evidenceRequired: jsonb("evidence_required")
      .$type<EvidenceRequirement[]>()
      .default(["git_commit", "test_output"])
      .notNull(),
    evidence: jsonb("evidence").$type<EvidencePayload | null>(),
    version: integer("version").default(1).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.id] }),
    index("idx_tasks_workspace_status_complexity").on(
      table.workspaceId,
      table.status,
      table.complexity
    ),
    index("idx_tasks_lease_expires").on(table.leaseExpiresAt),
  ]
);

export const taskDependencies = pgTable(
  "task_dependencies",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    taskId: text("task_id").notNull(),
    dependsOnTaskId: text("depends_on_task_id").notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.workspaceId, table.taskId, table.dependsOnTaskId],
    }),
    index("idx_task_deps_depends_on").on(table.workspaceId, table.dependsOnTaskId),
  ]
);

export const agentLogs = pgTable(
  "agent_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    taskId: text("task_id"),
    agentId: text("agent_id").notNull(),
    model: text("model"),
    action: text("action").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_logs_workspace_created").on(table.workspaceId, table.createdAt),
    index("idx_logs_workspace_task").on(table.workspaceId, table.taskId),
  ]
);

export const modelCatalog = pgTable("model_catalog", {
  modelId: text("model_id").primaryKey(),
  provider: text("provider").notNull(),
  displayName: text("display_name").notNull(),
  inputPricePerM: doublePrecision("input_price_per_m").notNull(),
  outputPricePerM: doublePrecision("output_price_per_m").notNull(),
  tier: text("tier").notNull(),
  contextWindow: integer("context_window").default(128000).notNull(),
  capabilities: jsonb("capabilities").$type<Record<string, unknown>>().default({}).notNull(),
  syncedAt: timestamp("synced_at", { withTimezone: true }).defaultNow().notNull(),
});

export const workspaceTokens = pgTable(
  "workspace_tokens",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    tokenPrefix: text("token_prefix").notNull(),
    tokenHash: text("token_hash").notNull(),
    role: text("role").notNull(),
    createdBy: text("created_by").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("uq_workspace_tokens_hash").on(table.tokenHash),
    index("idx_workspace_tokens_ws").on(table.workspaceId),
  ]
);

export const apiTokens = pgTable(
  "api_tokens",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    tokenHash: text("token_hash").notNull(),
    agentId: text("agent_id").notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex("uq_api_tokens_hash").on(table.tokenHash)]
);
