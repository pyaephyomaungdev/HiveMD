-- Durable browser subscriptions and at-least-once push delivery queue.
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  subject TEXT NOT NULL,
  subscription TEXT NOT NULL,
  vapid_public TEXT NOT NULL,
  lease INTEGER NOT NULL,
  ci INTEGER NOT NULL,
  review INTEGER NOT NULL,
  enabled_at INTEGER NOT NULL,
  lease_since INTEGER NOT NULL,
  ci_since INTEGER NOT NULL,
  review_since INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS push_jobs (
  event_id TEXT NOT NULL,
  subscription_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_at INTEGER NOT NULL,
  claim TEXT,
  claim_until INTEGER,
  delivered_at INTEGER,
  last_error TEXT,
  PRIMARY KEY (event_id, subscription_id)
);

CREATE INDEX IF NOT EXISTS idx_push_jobs_due ON push_jobs(workspace_id, delivered_at, next_at);

-- Optional GitHub webhook delivery recovery.
CREATE TABLE IF NOT EXISTS github_webhook_retries (
  workspace_id TEXT NOT NULL,
  source TEXT NOT NULL,
  guid TEXT NOT NULL,
  delivery_id INTEGER NOT NULL,
  last_delivered_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_at INTEGER NOT NULL,
  claim TEXT,
  claim_until INTEGER,
  PRIMARY KEY (workspace_id, source, guid)
);

CREATE TABLE IF NOT EXISTS github_webhook_scan (
  workspace_id TEXT NOT NULL,
  source TEXT NOT NULL,
  next_url TEXT,
  last_status INTEGER,
  last_checked_at INTEGER,
  next_scan_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (workspace_id, source)
);
