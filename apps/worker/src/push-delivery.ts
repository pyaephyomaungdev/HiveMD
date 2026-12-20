import { buildPushPayload, type PushSubscription } from "@block65/webcrypto-web-push";
import type { D1DatabaseLike } from "@hivemark/db";
import { z } from "zod";

export interface PushConfig { publicKey?: string; privateKey?: string; subject?: string; activeStaticSubjects?: string[] }
const allowedHosts = ["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com", "notify.windows.com"];
export const SubscriptionSchema = z.object({
  endpoint: z.string().url().max(2048).refine((value) => {
    try {
      const url = new URL(value);
      return url.protocol === "https:" && !url.username && !url.password && !url.port && allowedHosts.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`));
    } catch { return false; }
  }),
  expirationTime: z.number().nullable().optional(),
  keys: z.object({ p256dh: z.string().regex(/^[A-Za-z0-9_-]{87}$/), auth: z.string().regex(/^[A-Za-z0-9_-]{22}$/) }),
  preferences: z.object({ lease: z.boolean(), ci: z.boolean(), review: z.boolean() }),
});

export async function validSubscriptionKey(value: string): Promise<boolean> {
  try {
    const encoded = value.replace(/-/g, "+").replace(/_/g, "/");
    const bytes = Uint8Array.from(atob(encoded.padEnd(Math.ceil(encoded.length / 4) * 4, "=")), (character) => character.charCodeAt(0));
    await crypto.subtle.importKey("raw", bytes, { name: "ECDH", namedCurve: "P-256" }, false, []);
    return true;
  } catch { return false; }
}

type Row = { event_id: string; subscription_id: string; task_id: string; reason: string; subscription: string; attempts: number };
const statements = [
  `CREATE TABLE IF NOT EXISTS push_subscriptions (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, subject TEXT NOT NULL, subscription TEXT NOT NULL, vapid_public TEXT NOT NULL, lease INTEGER NOT NULL, ci INTEGER NOT NULL, review INTEGER NOT NULL, enabled_at INTEGER NOT NULL, lease_since INTEGER NOT NULL, ci_since INTEGER NOT NULL, review_since INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS push_jobs (event_id TEXT NOT NULL, subscription_id TEXT NOT NULL, workspace_id TEXT NOT NULL, task_id TEXT NOT NULL, reason TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL, claim TEXT, claim_until INTEGER, delivered_at INTEGER, last_error TEXT, PRIMARY KEY(event_id, subscription_id))`,
  `CREATE INDEX IF NOT EXISTS idx_push_jobs_due ON push_jobs(workspace_id, delivered_at, next_at)`,
];
export async function ensurePushTables(db: D1DatabaseLike) {
  for (const sql of statements) await db.prepare(sql).run();
}

export async function subscriptionId(workspaceId: string, subject: string, endpoint: string) {
  const data = new TextEncoder().encode(JSON.stringify([workspaceId, subject, endpoint]));
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", data)), (v) => v.toString(16).padStart(2, "0")).join("");
}

export async function saveSubscription(db: D1DatabaseLike, workspaceId: string, subject: string, input: z.infer<typeof SubscriptionSchema>, vapidPublicKey: string) {
  await ensurePushTables(db);
  const id = await subscriptionId(workspaceId, subject, input.endpoint);
  const { preferences, ...subscription } = input;
  const now = Date.now();
  await db.batch([
    db.prepare(`INSERT INTO push_subscriptions (id, workspace_id, subject, subscription, vapid_public, lease, ci, review, enabled_at, lease_since, ci_since, review_since) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET subscription=excluded.subscription, vapid_public=excluded.vapid_public,
        lease_since=CASE WHEN push_subscriptions.lease=0 AND excluded.lease=1 THEN excluded.lease_since ELSE push_subscriptions.lease_since END,
        ci_since=CASE WHEN push_subscriptions.ci=0 AND excluded.ci=1 THEN excluded.ci_since ELSE push_subscriptions.ci_since END,
        review_since=CASE WHEN push_subscriptions.review=0 AND excluded.review=1 THEN excluded.review_since ELSE push_subscriptions.review_since END,
        lease=excluded.lease, ci=excluded.ci, review=excluded.review`)
      .bind(id, workspaceId, subject, JSON.stringify(subscription), vapidPublicKey, Number(preferences.lease), Number(preferences.ci), Number(preferences.review), now, now, now, now),
    db.prepare(`DELETE FROM push_jobs WHERE subscription_id = ? AND delivered_at IS NULL AND ((reason = 'lease' AND ? = 0) OR (reason = 'ci' AND ? = 0) OR (reason = 'review' AND ? = 0))`)
      .bind(id, Number(preferences.lease), Number(preferences.ci), Number(preferences.review)),
  ]);
}

export async function deleteSubscription(db: D1DatabaseLike, workspaceId: string, subject: string, endpoint: string) {
  await ensurePushTables(db);
  const id = await subscriptionId(workspaceId, subject, endpoint);
  await db.batch([
    db.prepare("DELETE FROM push_jobs WHERE subscription_id = ? AND workspace_id = ?").bind(id, workspaceId),
    db.prepare("DELETE FROM push_subscriptions WHERE id = ? AND workspace_id = ? AND subject = ?").bind(id, workspaceId, subject),
  ]);
}

export async function enqueueAndDeliver(db: D1DatabaseLike, workspaceId: string, config: PushConfig, now = Date.now()) {
  if (!config.publicKey || !config.privateKey || !config.subject) return;
  await ensurePushTables(db);
  const validStatic = JSON.stringify(config.activeStaticSubjects ?? []);
  const expiredOwners = `s.workspace_id = ? AND (s.vapid_public <> ? OR ((substr(s.subject, 1, 6) = 'token:' AND NOT EXISTS (SELECT 1 FROM workspace_tokens t WHERE t.id = substr(s.subject, 7) AND t.workspace_id = s.workspace_id AND t.revoked_at IS NULL AND (t.expires_at IS NULL OR t.expires_at > ?))) OR (substr(s.subject, 1, 6) <> 'token:' AND NOT EXISTS (SELECT 1 FROM json_each(?) active WHERE active.value = s.subject))))`;
  await db.batch([
    db.prepare(`DELETE FROM push_jobs WHERE subscription_id IN (SELECT s.id FROM push_subscriptions s WHERE ${expiredOwners})`).bind(workspaceId, config.publicKey, now, validStatic),
    db.prepare(`DELETE FROM push_subscriptions WHERE id IN (SELECT s.id FROM push_subscriptions s WHERE ${expiredOwners})`).bind(workspaceId, config.publicKey, now, validStatic),
  ]);
  // Record active expired leases before any reaper changes their state.
  await db.prepare(`INSERT OR IGNORE INTO agent_logs (id, workspace_id, task_id, agent_id, model, action, payload_json, created_at)
    SELECT 'push-lease:' || workspace_id || ':' || id || ':' || COALESCE(claimed_at, 0), workspace_id, id, 'system', NULL, 'task.push_lease_expired', '{}', ?
    FROM tasks WHERE workspace_id = ? AND status IN ('claimed','in_progress') AND lease_expires_at IS NOT NULL AND lease_expires_at <= ?`).bind(now, workspaceId, now).run();
  await db.prepare(`INSERT OR IGNORE INTO push_jobs (event_id, subscription_id, workspace_id, task_id, reason, next_at)
    SELECT CASE WHEN l.action = 'lock.expired' AND json_extract(l.payload_json, '$.previousClaimedAt') IS NOT NULL
        THEN 'push-lease:' || l.workspace_id || ':' || l.task_id || ':' || json_extract(l.payload_json, '$.previousClaimedAt') ELSE l.id END,
      s.id, l.workspace_id, l.task_id,
      CASE WHEN l.action IN ('lock.expired','task.push_lease_expired') THEN 'lease'
        WHEN json_extract(l.payload_json, '$.details.conclusion') IN ('failure','timed_out') OR json_extract(l.payload_json, '$.details.status') IN ('failure','error') THEN 'ci' ELSE 'review' END, ?
    FROM agent_logs l JOIN push_subscriptions s ON s.workspace_id = l.workspace_id
    WHERE l.workspace_id = ? AND l.task_id IS NOT NULL AND l.created_at >= s.enabled_at
      AND ((l.action IN ('lock.expired','task.push_lease_expired') AND s.lease = 1 AND l.created_at >= s.lease_since)
        OR (l.action = 'task.github_webhook' AND s.ci = 1 AND l.created_at >= s.ci_since AND (json_extract(l.payload_json, '$.details.conclusion') IN ('failure','timed_out') OR json_extract(l.payload_json, '$.details.status') IN ('failure','error')))
        OR (l.action = 'task.github_webhook' AND s.review = 1 AND l.created_at >= s.review_since AND ((json_extract(l.payload_json, '$.event') = 'pull_request' AND json_extract(l.payload_json, '$.action') = 'review_requested') OR (json_extract(l.payload_json, '$.event') = 'pull_request_review' AND lower(json_extract(l.payload_json, '$.details.review')) = 'changes_requested'))))`).bind(now, workspaceId).run();
  // Claim a bounded batch atomically so overlapping scheduled runs do not deliver it twice.
  const claim = crypto.randomUUID();
  await db.prepare(`UPDATE push_jobs SET claim = ?, claim_until = ? WHERE rowid IN (SELECT rowid FROM push_jobs WHERE workspace_id = ? AND delivered_at IS NULL AND next_at <= ? AND (claim_until IS NULL OR claim_until < ?) ORDER BY next_at LIMIT 25)`).bind(claim, now + 600000, workspaceId, now, now).run();
  const rows = await db.prepare(`SELECT j.event_id, j.subscription_id, j.task_id, j.reason, j.attempts, s.subscription FROM push_jobs j JOIN push_subscriptions s ON s.id = j.subscription_id WHERE j.workspace_id = ? AND j.claim = ?`).bind(workspaceId, claim).all<Row>();
  for (const row of rows.results ?? []) {
    let retryAfterMs = 0;
    let errorSummary = "Push payload could not be prepared";
    try {
      const subscription = JSON.parse(row.subscription) as PushSubscription;
      const message = JSON.stringify({ workspaceId, taskId: row.task_id, reason: row.reason });
      const payload = await buildPushPayload({ data: message, options: { ttl: 604800 } }, subscription, { publicKey: config.publicKey, privateKey: config.privateKey, subject: config.subject });
      errorSummary = "Push service connection failed";
      const response = await fetch(subscription.endpoint, { ...payload, redirect: "error", signal: AbortSignal.timeout(10000) });
      if (response.status === 404 || response.status === 410) {
        await db.batch([db.prepare("DELETE FROM push_jobs WHERE subscription_id = ?").bind(row.subscription_id), db.prepare("DELETE FROM push_subscriptions WHERE id = ?").bind(row.subscription_id)]);
      } else if (!response.ok) {
        errorSummary = `Push service HTTP ${response.status}`;
        const retryAfter = response.headers.get("retry-after");
        if (retryAfter) {
          const seconds = Number(retryAfter);
          const wait = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryAfter) - Date.now();
          if (Number.isFinite(wait)) retryAfterMs = Math.max(0, Math.min(wait, 7 * 86400000));
        }
        throw new Error(`Push service returned ${response.status}`);
      } else await db.prepare("UPDATE push_jobs SET delivered_at = ?, claim = NULL, claim_until = NULL, last_error = NULL WHERE event_id = ? AND subscription_id = ? AND claim = ?").bind(Date.now(), row.event_id, row.subscription_id, claim).run();
    } catch {
      const delay = Math.max(retryAfterMs, Math.min(3600000, 60000 * 2 ** Math.min(row.attempts, 6)));
      await db.prepare("UPDATE push_jobs SET attempts = attempts + 1, next_at = ?, claim = NULL, claim_until = NULL, last_error = ? WHERE event_id = ? AND subscription_id = ? AND claim = ?").bind(Date.now() + delay, errorSummary, row.event_id, row.subscription_id, claim).run();
    }
  }
}
