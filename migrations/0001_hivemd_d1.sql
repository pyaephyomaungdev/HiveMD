-- HiveMD Cloudflare D1 Schema Migration v1
-- Compatible with Cloudflare D1 (SQLite 3.45+)

CREATE TABLE IF NOT EXISTS _hivemark_migrations (
  version INTEGER PRIMARY KEY,
  applied_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS workspaces (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  vault_path TEXT NOT NULL,
  clerk_org_id TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS nodes (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  rel_path TEXT NOT NULL,
  node_type TEXT NOT NULL,
  title TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  frontmatter_json TEXT NOT NULL DEFAULT '{}',
  word_count INTEGER NOT NULL DEFAULT 0,
  mtime_ms INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  UNIQUE(workspace_id, rel_path),
  UNIQUE(workspace_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_nodes_workspace_type ON nodes(workspace_id, node_type);

CREATE TABLE IF NOT EXISTS edges (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  source_node_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
  target_node_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
  edge_type TEXT NOT NULL,
  context_snippet TEXT
);

CREATE INDEX IF NOT EXISTS idx_edges_workspace_source ON edges(workspace_id, source_node_id);
CREATE INDEX IF NOT EXISTS idx_edges_workspace_target ON edges(workspace_id, target_node_id);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT NOT NULL,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  node_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  status TEXT NOT NULL,
  complexity TEXT NOT NULL,
  preferred_model TEXT,
  resolved_model TEXT,
  cluster_slug TEXT,
  assignee TEXT,
  claimed_at INTEGER,
  lease_expires_at INTEGER,
  evidence_required_json TEXT NOT NULL DEFAULT '["git_commit","test_output"]',
  evidence_json TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (workspace_id, id)
);

CREATE INDEX IF NOT EXISTS idx_tasks_workspace_status_complexity ON tasks(workspace_id, status, complexity);
CREATE INDEX IF NOT EXISTS idx_tasks_lease_expires ON tasks(lease_expires_at);

CREATE TABLE IF NOT EXISTS task_dependencies (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  task_id TEXT NOT NULL,
  depends_on_task_id TEXT NOT NULL,
  PRIMARY KEY (workspace_id, task_id, depends_on_task_id)
);

CREATE INDEX IF NOT EXISTS idx_task_deps_depends_on ON task_dependencies(workspace_id, depends_on_task_id);

CREATE TABLE IF NOT EXISTS agent_logs (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  task_id TEXT,
  agent_id TEXT NOT NULL,
  model TEXT,
  action TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_logs_workspace_created ON agent_logs(workspace_id, created_at);
CREATE INDEX IF NOT EXISTS idx_logs_workspace_task ON agent_logs(workspace_id, task_id);

CREATE TABLE IF NOT EXISTS model_catalog (
  model_id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  display_name TEXT NOT NULL,
  input_price_per_m REAL NOT NULL,
  output_price_per_m REAL NOT NULL,
  tier TEXT NOT NULL,
  context_window INTEGER NOT NULL DEFAULT 128000,
  capabilities_json TEXT NOT NULL DEFAULT '{}',
  synced_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS workspace_tokens (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  token_prefix TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL,
  created_by TEXT NOT NULL,
  expires_at INTEGER,
  revoked_at INTEGER,
  last_used_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_workspace_tokens_ws ON workspace_tokens(workspace_id);

CREATE TABLE IF NOT EXISTS vault_files (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  rel_path TEXT NOT NULL,
  content TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  updated_by TEXT NOT NULL DEFAULT 'system',
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (workspace_id, rel_path)
);

CREATE TABLE IF NOT EXISTS vault_assets (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  rel_path TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  data_base64 TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (workspace_id, rel_path)
);

INSERT OR IGNORE INTO _hivemark_migrations (version, applied_at) VALUES (1, unixepoch() * 1000);
