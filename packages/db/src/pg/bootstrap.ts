import type pg from "pg";

/**
 * Creates the tables declared in `schema.ts`. Keep the two in step:
 * `test/pg-schema.test.ts` compares every table and column.
 */
const TABLES: Record<string, string> = {
  workspaces: `
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    slug text NOT NULL,
    name text NOT NULL,
    vault_path text NOT NULL,
    clerk_org_id text,
    created_at timestamptz NOT NULL DEFAULT now()`,
  nodes: `
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    slug text NOT NULL,
    rel_path text NOT NULL,
    node_type text NOT NULL,
    title text NOT NULL,
    content_hash text NOT NULL,
    frontmatter jsonb NOT NULL DEFAULT '{}'::jsonb,
    word_count integer NOT NULL DEFAULT 0,
    mtime_ms bigint NOT NULL DEFAULT 0,
    updated_at timestamptz NOT NULL DEFAULT now()`,
  edges: `
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    source_node_id uuid NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
    target_node_id uuid NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
    edge_type text NOT NULL,
    context_snippet text`,
  tasks: `
    id text NOT NULL,
    workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    node_id uuid NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
    title text NOT NULL,
    status text NOT NULL,
    complexity text NOT NULL,
    preferred_model text,
    resolved_model text,
    cluster_slug text,
    assignee text,
    claimed_at timestamptz,
    lease_expires_at timestamptz,
    evidence_required jsonb NOT NULL DEFAULT '["git_commit","test_output"]'::jsonb,
    evidence jsonb,
    version integer NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (workspace_id, id)`,
  task_dependencies: `
    workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    task_id text NOT NULL,
    depends_on_task_id text NOT NULL,
    PRIMARY KEY (workspace_id, task_id, depends_on_task_id)`,
  agent_logs: `
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    task_id text,
    agent_id text NOT NULL,
    model text,
    action text NOT NULL,
    payload jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now()`,
  model_catalog: `
    model_id text PRIMARY KEY,
    provider text NOT NULL,
    display_name text NOT NULL,
    input_price_per_m double precision NOT NULL,
    output_price_per_m double precision NOT NULL,
    tier text NOT NULL,
    context_window integer NOT NULL DEFAULT 128000,
    capabilities jsonb NOT NULL DEFAULT '{}'::jsonb,
    synced_at timestamptz NOT NULL DEFAULT now()`,
  workspace_tokens: `
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name text NOT NULL,
    token_prefix text NOT NULL,
    token_hash text NOT NULL,
    role text NOT NULL,
    created_by text NOT NULL,
    expires_at timestamptz,
    revoked_at timestamptz,
    last_used_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()`,
  api_tokens: `
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name text NOT NULL,
    token_hash text NOT NULL,
    agent_id text NOT NULL,
    last_used_at timestamptz,
    revoked_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()`,
};

const INDEXES = `
CREATE UNIQUE INDEX IF NOT EXISTS uq_workspaces_slug ON workspaces (slug);
CREATE UNIQUE INDEX IF NOT EXISTS uq_nodes_workspace_rel_path ON nodes (workspace_id, rel_path);
CREATE UNIQUE INDEX IF NOT EXISTS uq_nodes_workspace_slug ON nodes (workspace_id, slug);
CREATE INDEX IF NOT EXISTS idx_nodes_workspace_type ON nodes (workspace_id, node_type);
CREATE INDEX IF NOT EXISTS idx_edges_workspace_source ON edges (workspace_id, source_node_id);
CREATE INDEX IF NOT EXISTS idx_edges_workspace_target ON edges (workspace_id, target_node_id);
CREATE INDEX IF NOT EXISTS idx_tasks_workspace_status_complexity ON tasks (workspace_id, status, complexity);
CREATE INDEX IF NOT EXISTS idx_tasks_lease_expires ON tasks (lease_expires_at);
CREATE INDEX IF NOT EXISTS idx_task_deps_depends_on ON task_dependencies (workspace_id, depends_on_task_id);
CREATE INDEX IF NOT EXISTS idx_logs_workspace_created ON agent_logs (workspace_id, created_at);
CREATE INDEX IF NOT EXISTS idx_logs_workspace_task ON agent_logs (workspace_id, task_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_workspace_tokens_hash ON workspace_tokens (token_hash);
CREATE INDEX IF NOT EXISTS idx_workspace_tokens_ws ON workspace_tokens (workspace_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_api_tokens_hash ON api_tokens (token_hash);
`;

/** Arbitrary key: only one server may create the schema at a time. */
const SCHEMA_LOCK_KEY = 4_310_001;

/**
 * Creates any missing tables and indexes. When all tables exist nothing is
 * written, so a database role without CREATE rights can run against a schema
 * somebody else set up.
 */
export async function bootstrapPostgresSchema(pool: pg.Pool): Promise<void> {
  const names = Object.keys(TABLES);
  const existing = await pool.query<{ count: number }>(
    "SELECT count(to_regclass(name))::int AS count FROM unnest($1::text[]) AS name",
    [names]
  );
  if (existing.rows[0]?.count === names.length) return;

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock($1)", [SCHEMA_LOCK_KEY]);
    for (const [name, columns] of Object.entries(TABLES)) {
      await client.query(`CREATE TABLE IF NOT EXISTS ${name} (${columns})`);
    }
    await client.query(INDEXES);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
