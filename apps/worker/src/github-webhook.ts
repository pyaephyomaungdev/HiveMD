import type { D1DatabaseLike } from "@hivemark/db";
import { z } from "zod";

const eventPayload = z.object({
  action: z.string().max(100).optional(),
  repository: z.object({ full_name: z.string().max(150) }),
  number: z.number().int().positive().optional(),
  pull_request: z.object({ number: z.number().int().positive().optional(), state: z.string().optional(), merged: z.boolean().optional(), head: z.object({ sha: z.string().optional() }).optional(), merge_commit_sha: z.string().nullable().optional() }).passthrough().optional(),
  review: z.object({ state: z.string().optional(), commit_id: z.string().nullable().optional() }).passthrough().optional(),
  sha: z.string().optional(),
  state: z.string().optional(),
  check_run: z.object({ pull_requests: z.array(z.object({ number: z.number().int().positive() })).max(100).optional(), head_sha: z.string().optional(), status: z.string().optional(), conclusion: z.string().nullable().optional() }).passthrough().optional(),
  check_suite: z.object({ pull_requests: z.array(z.object({ number: z.number().int().positive() })).max(100).optional(), head_sha: z.string().optional(), status: z.string().optional(), conclusion: z.string().nullable().optional() }).passthrough().optional(),
}).passthrough();

const supportedEvents = new Set(["pull_request", "pull_request_review", "check_run", "check_suite", "status"]);

export async function handleGitHubWebhook(request: Request, db: D1DatabaseLike, workspaceId: string, repository: string | undefined, secret: string | undefined): Promise<Response> {
  if (!secret || !repository) return Response.json({ message: "GitHub webhook is not configured." }, { status: 503 });
  const signature = request.headers.get("x-hub-signature-256") ?? "";
  const delivery = request.headers.get("x-github-delivery") ?? "";
  const event = request.headers.get("x-github-event") ?? "";
  if (!/^sha256=[a-f0-9]{64}$/i.test(signature) || !/^[a-f0-9-]{1,80}$/i.test(delivery)) {
    return Response.json({ message: "Invalid webhook headers." }, { status: 400 });
  }
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > 1_048_576) return Response.json({ message: "Webhook payload is too large." }, { status: 413 });
  const reader = request.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (reader) {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 1_048_576) {
        await reader.cancel();
        return Response.json({ message: "Webhook payload is too large." }, { status: 413 });
      }
      chunks.push(value);
    }
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const digest = Uint8Array.from(signature.slice(7).match(/../g)!, (pair) => Number.parseInt(pair, 16));
  if (!await crypto.subtle.verify("HMAC", key, digest, bytes)) return Response.json({ message: "Invalid webhook signature." }, { status: 401 });
  if (event === "ping") return Response.json({ accepted: true });
  if (!supportedEvents.has(event)) return Response.json({ accepted: true, ignored: true });
  let body: unknown;
  try { body = JSON.parse(new TextDecoder().decode(bytes)); }
  catch { return Response.json({ message: "Invalid webhook JSON." }, { status: 400 }); }
  const parsed = eventPayload.safeParse(body);
  if (!parsed.success) return Response.json({ message: "Invalid webhook payload." }, { status: 400 });
  const payload = parsed.data;
  if (payload.repository.full_name.toLowerCase() !== repository.trim().toLowerCase()) {
    return Response.json({ message: "Repository does not match the configured workspace." }, { status: 403 });
  }
  const numbers = [...new Set([payload.number, payload.pull_request?.number, ...(payload.check_run?.pull_requests ?? []).map((pr) => pr.number), ...(payload.check_suite?.pull_requests ?? []).map((pr) => pr.number)].filter((n): n is number => n !== undefined))];
  const details = {
    status: payload.pull_request?.merged ? "merged" : payload.pull_request?.state ?? payload.check_run?.status ?? payload.check_suite?.status ?? payload.state,
    conclusion: payload.check_run?.conclusion ?? payload.check_suite?.conclusion,
    review: payload.review?.state,
    headSha: payload.pull_request?.head?.sha ?? payload.check_run?.head_sha ?? payload.check_suite?.head_sha ?? payload.sha ?? payload.review?.commit_id,
    mergeSha: payload.pull_request?.merged ? payload.pull_request.merge_commit_sha : undefined,
  };
  await db.prepare(`CREATE TABLE IF NOT EXISTS github_webhook_events (workspace_id TEXT NOT NULL, delivery_id TEXT NOT NULL, event TEXT NOT NULL, action TEXT, repository TEXT NOT NULL, pull_numbers TEXT NOT NULL, details TEXT NOT NULL, received_at INTEGER NOT NULL, PRIMARY KEY(workspace_id, delivery_id))`).run();
  const receivedAt = Date.now();
  const normalizedRepository = repository.trim().toLowerCase();
  const insertEvent = db.prepare(`INSERT OR IGNORE INTO github_webhook_events (workspace_id, delivery_id, event, action, repository, pull_numbers, details, received_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(workspaceId, delivery, event, payload.action ?? null, normalizedRepository, JSON.stringify(numbers), JSON.stringify(details), receivedAt);
  const insertTaskEvents = db.prepare(`INSERT OR IGNORE INTO agent_logs (id, workspace_id, task_id, agent_id, model, action, payload_json, created_at)
    SELECT DISTINCT ? || ':' || links.workspace_id || ':' || links.task_id, links.workspace_id, links.task_id, 'github', NULL, 'task.github_webhook',
      json_object('event', ?, 'action', ?, 'repository', ?, 'details', json(?)), ?
    FROM agent_logs AS links
    WHERE links.workspace_id = ? AND links.action = 'task.pull_request_linked' AND links.task_id IS NOT NULL
      AND (EXISTS (SELECT 1 FROM json_each(?) AS prs WHERE lower(json_extract(links.payload_json, '$.url')) = 'https://github.com/' || ? || '/pull/' || prs.value)
        OR (? IS NOT NULL AND lower(json_extract(links.payload_json, '$.snapshot.headSha')) = lower(?)
          AND instr(lower(json_extract(links.payload_json, '$.url')), 'https://github.com/' || ? || '/pull/') = 1))`)
    .bind(delivery, event, payload.action ?? null, normalizedRepository, JSON.stringify(details), receivedAt, workspaceId, JSON.stringify(numbers), normalizedRepository, details.headSha ?? null, details.headSha ?? null, normalizedRepository);
  const [result] = await db.batch([insertEvent, insertTaskEvents]);
  return Response.json({ accepted: true, duplicate: !result?.meta?.changes });
}
