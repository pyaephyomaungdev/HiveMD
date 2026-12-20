import type { D1DatabaseLike } from "@hivemark/db";
import { z } from "zod";

const deliveriesSchema = z.array(z.object({
  id: z.number().int().positive(),
  guid: z.string().regex(/^[a-f0-9-]{1,80}$/i),
  status: z.string(),
  event: z.string(),
  delivered_at: z.string(),
})).max(100);
const supported = new Set(["pull_request", "pull_request_review", "check_run", "check_suite", "status"]);

export async function ensureGitHubRecoveryTables(db: D1DatabaseLike) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS github_webhook_events (workspace_id TEXT NOT NULL, delivery_id TEXT NOT NULL, event TEXT NOT NULL, action TEXT, repository TEXT NOT NULL, pull_numbers TEXT NOT NULL, details TEXT NOT NULL, received_at INTEGER NOT NULL, PRIMARY KEY(workspace_id, delivery_id))`).run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS github_webhook_retries (workspace_id TEXT NOT NULL, source TEXT NOT NULL, guid TEXT NOT NULL, delivery_id INTEGER NOT NULL, last_delivered_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL, claim TEXT, claim_until INTEGER, PRIMARY KEY (workspace_id, source, guid))`).run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS github_webhook_scan (workspace_id TEXT NOT NULL, source TEXT NOT NULL, next_url TEXT, last_status INTEGER, last_checked_at INTEGER, next_scan_at INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (workspace_id, source))`).run();
}

function retryDelay(response: Response | undefined, fallback: number) {
  if (!response) return fallback;
  const retryAfter = response.headers.get("retry-after");
  const seconds = retryAfter ? Number(retryAfter) : 0;
  const requested = retryAfter && !Number.isFinite(seconds) ? Date.parse(retryAfter) - Date.now() : seconds * 1000;
  const reset = response.headers.get("x-ratelimit-remaining") === "0" ? Number(response.headers.get("x-ratelimit-reset")) * 1000 - Date.now() : 0;
  return Math.max(fallback, Number.isFinite(requested) ? Math.min(requested, 7 * 86400000) : 0, Number.isFinite(reset) ? Math.min(reset, 7 * 86400000) : 0);
}

export function isGitHubRecoveryConfigured(config: { repository?: string; hookId?: string; token?: string }): boolean {
  const repository = config.repository?.trim().toLowerCase();
  return Boolean(repository && /^[a-z\d][a-z\d-]{0,38}\/[a-z\d_.-]{1,100}$/i.test(repository) && ![".", ".."].includes(repository.split("/")[1] ?? "") && /^\d{1,20}$/.test(config.hookId ?? "") && config.token);
}

export async function recoverGitHubDeliveries(db: D1DatabaseLike, workspaceId: string, config: { repository?: string; hookId?: string; token?: string }, now = Date.now()) {
  if (!isGitHubRecoveryConfigured(config)) return;
  const repository = config.repository!.trim().toLowerCase();
  const source = `${repository}:${config.hookId}`;
  await ensureGitHubRecoveryTables(db);
  const base = `https://api.github.com/repos/${repository}/hooks/${config.hookId}/deliveries`;
  const state = await db.prepare("SELECT next_url, next_scan_at FROM github_webhook_scan WHERE workspace_id = ? AND source = ?").bind(workspaceId, source).first<{ next_url: string | null; next_scan_at: number }>();
  const validUrl = (value: string) => {
    try { const url = new URL(value); return url.origin === "https://api.github.com" && url.pathname === new URL(base).pathname; }
    catch { return false; }
  };
  let cooldownUntil = state?.next_scan_at ?? 0;
  let next = cooldownUntil > now ? "" : state?.next_url && validUrl(state.next_url) ? state.next_url : `${base}?per_page=100`;
  const headers = { Accept: "application/vnd.github+json", Authorization: `Bearer ${config.token}`, "User-Agent": "HiveMD", "X-GitHub-Api-Version": "2022-11-28" };
  for (let page = 0; page < 5 && next; page++) {
    let response: Response;
    try { response = await fetch(next, { headers, redirect: "error", signal: AbortSignal.timeout(10000) }); }
    catch {
      cooldownUntil = now + 60000;
      await db.prepare(`INSERT INTO github_webhook_scan (workspace_id, source, next_url, last_status, last_checked_at, next_scan_at) VALUES (?, ?, ?, 0, ?, ?) ON CONFLICT(workspace_id, source) DO UPDATE SET next_url=excluded.next_url, last_status=excluded.last_status, last_checked_at=excluded.last_checked_at, next_scan_at=excluded.next_scan_at`).bind(workspaceId, source, next, now, cooldownUntil).run();
      break;
    }
    if (!response.ok) {
      cooldownUntil = now + retryDelay(response, 60000);
      await db.prepare(`INSERT INTO github_webhook_scan (workspace_id, source, next_url, last_status, last_checked_at, next_scan_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(workspace_id, source) DO UPDATE SET next_url=excluded.next_url, last_status=excluded.last_status, last_checked_at=excluded.last_checked_at, next_scan_at=excluded.next_scan_at`).bind(workspaceId, source, next, response.status, now, cooldownUntil).run();
      break;
    }
    const parsed = deliveriesSchema.safeParse(await response.json().catch(() => null));
    if (!parsed.success) {
      cooldownUntil = now + 60000;
      await db.prepare(`INSERT INTO github_webhook_scan (workspace_id, source, next_url, last_status, last_checked_at, next_scan_at) VALUES (?, ?, ?, -1, ?, ?) ON CONFLICT(workspace_id, source) DO UPDATE SET next_url=excluded.next_url, last_status=excluded.last_status, last_checked_at=excluded.last_checked_at, next_scan_at=excluded.next_scan_at`).bind(workspaceId, source, next, now, cooldownUntil).run();
      break;
    }
    for (const delivery of parsed.data) {
      const deliveredAt = Date.parse(delivery.delivered_at);
      if (delivery.status === "OK" || !supported.has(delivery.event) || !Number.isFinite(deliveredAt) || deliveredAt < now - 3 * 86400000) continue;
      await db.prepare(`INSERT INTO github_webhook_retries (workspace_id, source, guid, delivery_id, last_delivered_at, expires_at, next_at) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(workspace_id, source, guid) DO UPDATE SET delivery_id=excluded.delivery_id, last_delivered_at=excluded.last_delivered_at, expires_at=excluded.expires_at
        WHERE excluded.last_delivered_at >= github_webhook_retries.last_delivered_at`).bind(workspaceId, source, delivery.guid, delivery.id, deliveredAt, deliveredAt + 3 * 86400000, now).run();
    }
    const link = response.headers.get("link")?.split(",").map((item) => item.trim()).find((item) => /;\s*rel="next"/i.test(item));
    const candidate = link?.match(/^<([^>]+)>/)?.[1];
    next = candidate && validUrl(candidate) ? candidate : "";
    await db.prepare(`INSERT INTO github_webhook_scan (workspace_id, source, next_url, last_status, last_checked_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(workspace_id, source) DO UPDATE SET next_url=excluded.next_url, last_status=excluded.last_status, last_checked_at=excluded.last_checked_at, next_scan_at=0`).bind(workspaceId, source, next || null, response.status, now).run();
  }
  if (cooldownUntil > now) {
    await db.prepare("UPDATE github_webhook_retries SET next_at = MAX(next_at, ?) WHERE workspace_id = ? AND source = ?").bind(cooldownUntil, workspaceId, source).run();
  }
  await db.prepare("DELETE FROM github_webhook_retries WHERE workspace_id = ? AND source = ? AND expires_at < ?").bind(workspaceId, source, now).run();
  const claim = crypto.randomUUID();
  await db.prepare(`UPDATE github_webhook_retries SET claim = ?, claim_until = ? WHERE rowid IN (SELECT rowid FROM github_webhook_retries WHERE workspace_id = ? AND source = ? AND next_at <= ? AND (claim_until IS NULL OR claim_until < ?) ORDER BY next_at LIMIT 10)`).bind(claim, now + 180000, workspaceId, source, now, now).run();
  const pending = await db.prepare(`SELECT guid, delivery_id, attempts FROM github_webhook_retries WHERE workspace_id = ? AND source = ? AND claim = ?`).bind(workspaceId, source, claim).all<{ guid: string; delivery_id: number; attempts: number }>();
  for (const delivery of pending.results ?? []) {
    const received = await db.prepare("SELECT delivery_id FROM github_webhook_events WHERE workspace_id = ? AND delivery_id = ?").bind(workspaceId, delivery.guid).first();
    if (received) {
      await db.prepare("DELETE FROM github_webhook_retries WHERE workspace_id = ? AND source = ? AND guid = ? AND claim = ?").bind(workspaceId, source, delivery.guid, claim).run();
      continue;
    }
    let delay = Math.min(3600000, 60000 * 2 ** Math.min(delivery.attempts, 6));
    try {
      const response = await fetch(`${base}/${delivery.delivery_id}/attempts`, { method: "POST", headers, redirect: "error", signal: AbortSignal.timeout(10000) });
      delay = retryDelay(response, delay);
    } catch { /* The pending row remains available for the next retry. */ }
    await db.prepare("UPDATE github_webhook_retries SET attempts=attempts+1, next_at=?, claim=NULL, claim_until=NULL WHERE workspace_id=? AND source=? AND guid=? AND claim=?").bind(Date.now() + delay, workspaceId, source, delivery.guid, claim).run();
  }
}
