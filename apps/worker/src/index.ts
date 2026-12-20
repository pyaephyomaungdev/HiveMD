import { ensureGitHubRecoveryTables, isGitHubRecoveryConfigured, recoverGitHubDeliveries } from "./github-recovery.js";
import { deleteSubscription, enqueueAndDeliver, ensurePushTables, saveSubscription, subscriptionId, SubscriptionSchema, validSubscriptionKey } from "./push-delivery.js";
import { handleGitHubWebhook } from "./github-webhook.js";
import {
  McpServer,
  ResourceTemplate,
} from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import {
  CircularDependencyError,
  EvidenceGateError,
  EvidencePayloadSchema,
  EvidenceRequirementSchema,
  InvalidTransitionError,
  buildNextTaskPrompt,
  LinkTaskPullRequestSchema,
  ReportProgressToolSchema,
  ResumeTaskToolSchema,
  TaskComplexitySchema,
  TaskStatusSchema,
  ReviewTaskIdsSchema,
  VaultPathError,
  normalizeSlug,
  parseMarkdownDocument,
  parseTaskScope,
} from "@hivemark/core";
import type { D1DatabaseLike, WorkspaceRole } from "@hivemark/db";
import { CloudHivemarkService, type R2BucketLike } from "./cloud-vault.js";

export interface FetcherLike {
  fetch(request: Request): Promise<Response>;
}

export interface Env {
  DB: D1DatabaseLike;
  VAULT_ASSETS?: R2BucketLike;
  ASSETS?: FetcherLike;
  AUTH_MODE?: string;
  HIVEMARK_ADMIN_TOKEN?: string;
  HIVEMARK_AGENT_API_TOKEN?: string;
  HIVEMARK_WORKSPACE_SLUG?: string;
  HIVEMARK_WORKSPACE_NAME?: string;
  HIVEMARK_CORS_ORIGINS?: string;
  HIVEMD_GITHUB_REPOSITORY?: string;
  HIVEMD_GITHUB_TOKEN?: string;
  HIVEMD_GITHUB_WEBHOOK_SECRET?: string;
  HIVEMD_GITHUB_WEBHOOK_ID?: string;
  HIVEMD_GITHUB_WEBHOOK_TOKEN?: string;
  HIVEMD_VAPID_PUBLIC_KEY?: string;
  HIVEMD_VAPID_PRIVATE_KEY?: string;
  HIVEMD_VAPID_SUBJECT?: string;
}

interface WorkerPrincipal {
  mode: "admin_token" | "agent_token" | "workspace_token";
  subject: string;
  tokenId?: string;
  role: WorkspaceRole;
  authVia: "bearer" | "cookie";
}

const SESSION_COOKIE_NAME = "hm_session";
const ROLE_RANK: Record<WorkspaceRole, number> = {
  viewer: 1,
  agent: 2,
  admin: 3,
};

const authFailBuckets = new Map<string, number[]>();
const MAX_AUTH_BUCKET_ENTRIES = 5_000;

function pruneAuthBuckets(cutoff: number): void {
  if (authFailBuckets.size <= MAX_AUTH_BUCKET_ENTRIES) return;
  for (const [key, list] of authFailBuckets.entries()) {
    const fresh = list.filter((ts) => ts > cutoff);
    if (fresh.length === 0) {
      authFailBuckets.delete(key);
    } else {
      authFailBuckets.set(key, fresh);
    }
  }
  while (authFailBuckets.size > MAX_AUTH_BUCKET_ENTRIES) {
    const oldestKey = authFailBuckets.keys().next().value;
    if (oldestKey === undefined) break;
    authFailBuckets.delete(oldestKey);
  }
}

function isRateLimitedAuth(ip: string): boolean {
  const cutoff = Date.now() - 60_000;
  const stamps = (authFailBuckets.get(ip) ?? []).filter((ts) => ts > cutoff);
  if (stamps.length === 0) {
    authFailBuckets.delete(ip);
    return false;
  }
  authFailBuckets.set(ip, stamps);
  return stamps.length >= 10;
}

function recordAuthFailure(ip: string): void {
  const cutoff = Date.now() - 60_000;
  pruneAuthBuckets(cutoff);
  const stamps = (authFailBuckets.get(ip) ?? []).filter((ts) => ts > cutoff);
  stamps.push(Date.now());
  authFailBuckets.set(ip, stamps);
}

async function sha256Bytes(value: string): Promise<Uint8Array> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value)
  );
  return new Uint8Array(digest);
}

async function sha256Hex(value: string): Promise<string> {
  const bytes = await sha256Bytes(value);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function constantTimeEqual(a: string, b: string): Promise<boolean> {
  const [ha, hb] = await Promise.all([sha256Bytes(a), sha256Bytes(b)]);
  if (ha.length !== hb.length) return false;
  let diff = 0;
  for (let i = 0; i < ha.length; i += 1) {
    diff |= ha[i]! ^ hb[i]!;
  }
  return diff === 0;
}

async function signCookiePayload(
  payload: string,
  secret: string
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(payload)
  );
  return btoa(String.fromCharCode(...new Uint8Array(sig)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

async function createSessionCookie(
  rawToken: string,
  adminSecret: string
): Promise<string> {
  const tokenHash = await sha256Hex(rawToken);
  const exp = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 7;
  const payload = `${tokenHash}.${exp}`;
  const sig = await signCookiePayload(payload, adminSecret);
  return `${payload}.${sig}`;
}

async function verifySessionCookie(
  cookieValue: string,
  adminSecret: string
): Promise<{ tokenHash: string } | null> {
  const parts = cookieValue.split(".");
  if (parts.length !== 3) return null;
  const [tokenHash, expStr, sig] = parts;
  if (!tokenHash || !expStr || !sig) return null;
  const exp = Number.parseInt(expStr, 10);
  if (!Number.isFinite(exp) || exp * 1000 <= Date.now()) return null;
  const expected = await signCookiePayload(`${tokenHash}.${expStr}`, adminSecret);
  if (!(await constantTimeEqual(sig, expected))) return null;
  return { tokenHash };
}

function getCookie(req: Request, name: string): string | null {
  const header = req.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

function jsonResponse(
  data: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      ...extraHeaders,
    },
  });
}

async function resolvePrincipal(
  request: Request,
  env: Env,
  service: CloudHivemarkService
): Promise<WorkerPrincipal | null> {
  const adminToken = env.HIVEMARK_ADMIN_TOKEN?.trim();
  const agentToken = env.HIVEMARK_AGENT_API_TOKEN?.trim();
  const authHeader = request.headers.get("authorization");

  if (authHeader) {
    const m = authHeader.match(/^Bearer\s+(.+)$/i);
    const token = m?.[1]?.trim();
    if (token) {
      if (adminToken && (await constantTimeEqual(token, adminToken))) {
        return {
          mode: "admin_token",
          subject: "workspace-admin",
          role: "admin",
          authVia: "bearer",
        };
      }
      if (agentToken && (await constantTimeEqual(token, agentToken))) {
        return {
          mode: "agent_token",
          subject: "agent-api-token",
          role: "agent",
          authVia: "bearer",
        };
      }
      const matched = await service.repo.verifyWorkspaceTokenHash(
        await sha256Hex(token)
      );
      if (matched) {
        return {
          mode: "workspace_token",
          subject: matched.token.name,
          tokenId: matched.token.id,
          role: matched.token.role,
          authVia: "bearer",
        };
      }
    }
  }

  const cookieVal = getCookie(request, SESSION_COOKIE_NAME);
  if (cookieVal && adminToken) {
    const verified = await verifySessionCookie(cookieVal, adminToken);
    if (verified) {
      if (
        await constantTimeEqual(verified.tokenHash, await sha256Hex(adminToken))
      ) {
        return {
          mode: "admin_token",
          subject: "workspace-admin",
          role: "admin",
          authVia: "cookie",
        };
      }
      if (
        agentToken &&
        (await constantTimeEqual(verified.tokenHash, await sha256Hex(agentToken)))
      ) {
        return {
          mode: "agent_token",
          subject: "agent-api-token",
          role: "agent",
          authVia: "cookie",
        };
      }
      const matched = await service.repo.verifyWorkspaceTokenHash(
        verified.tokenHash
      );
      if (matched) {
        return {
          mode: "workspace_token",
          subject: matched.token.name,
          tokenId: matched.token.id,
          role: matched.token.role,
          authVia: "cookie",
        };
      }
    }
  }

  return null;
}

const CreateTokenBodySchema = z.object({
  name: z.string().trim().min(1).max(120),
  role: z.enum(["admin", "agent", "viewer"]),
  expiresInDays: z.number().int().positive().max(3650).nullable().optional(),
});

const CreateTaskBodySchema = z.object({
  title: z.string().min(1),
  objective: z.string().min(1),
  complexity: TaskComplexitySchema.optional(),
  cluster: z.string().nullable().optional(),
  dependsOn: z.array(z.string()).optional(),
  relatedDocs: z.array(z.string()).optional(),
  evidenceRequired: z.array(EvidenceRequirementSchema).optional(),
  preferredModel: z.string().nullable().optional(),
  agentId: z.string().optional(),
  scope: z.array(z.string().min(1)).max(50).optional(),
});

const ClaimTaskBodySchema = z.object({
  agentId: z.string().min(1).optional(),
  currentModel: z.string().min(1).optional(),
  skills: z.array(z.string()).optional(),
  cluster: z.string().optional(),
  clusterSlug: z.string().optional(),
  taskId: z.string().min(1).optional(),
});

const HandoffTaskBodySchema = z.object({
  agentId: z.string().min(1).optional(),
  nextComplexity: TaskComplexitySchema.optional(),
  notes: z.string().min(1),
  targetStatus: z.enum(["ready", "review"]).optional(),
});

const CompleteTaskBodySchema = z.object({
  agentId: z.string().min(1).optional(),
  resolvedModel: z.string().nullable().optional(),
  evidence: EvidencePayloadSchema,
});

const RenewLeaseBodySchema = z.object({
  agentId: z.string().min(1).optional(),
});

const WriteVaultFileBodySchema = z.object({
  relPath: z.string().min(1),
  content: z.string(),
});

const CreateVaultFolderBodySchema = z.object({
  relPath: z.string().min(1),
});

const RenameVaultFileBodySchema = z.object({
  fromRelPath: z.string().min(1),
  toRelPath: z.string().min(1),
});

const UploadVaultAssetBodySchema = z.object({
  filename: z.string().min(1),
  mimeType: z.string().min(1),
  dataBase64: z.string().min(1),
});

function createWorkerMcpServer(
  service: CloudHivemarkService,
  readOnly: boolean,
  actor: string
): McpServer {
  const server = new McpServer({ name: "hivemd", version: "0.2.0" });
  const assertWrite = () => {
    if (readOnly) {
      throw new Error("Forbidden: viewer tokens have read-only MCP access.");
    }
  };
  const ok = (data: unknown) => ({
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
  });
  const fail = (err: unknown) => ({
    isError: true,
    content: [
      {
        type: "text" as const,
        text: JSON.stringify({
          error: err instanceof Error ? err.name : "Error",
          message: err instanceof Error ? err.message : String(err),
        }),
      },
    ],
  });

  server.registerTool(
    "claim_next_task",
    {
      description:
        "Atomically claim the next ready task on Cloudflare D1. Tasks whose `scope` overlaps a task another agent holds are skipped (path lock).",
      inputSchema: {
        task_id: z.string().trim().min(1).optional(),
        agent_id: z.string().min(1).optional(),
        current_model: z.string().min(1).optional(),
        skills: z.array(z.string()).optional(),
        cluster: z.string().optional(),
      },
    },
    async (args) => {
      try {
        assertWrite();
        return ok(
          await service.claimNextTask({
            taskId: args.task_id,
            agentId: args.agent_id,
            currentModel: args.current_model ?? "auto",
            skills: args.skills,
            clusterSlug: args.cluster,
          })
        );
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.registerTool(
    "get_graph_context",
    {
      description: "Retrieve 1-hop or 2-hop [[wikilink]] context for a task.",
      inputSchema: {
        task_id: z.string().min(1),
        depth: z.union([z.literal(1), z.literal(2)]).optional(),
        max_nodes: z.number().int().positive().max(100).optional(),
        max_chars: z.number().int().positive().max(100000).optional(),
      },
    },
    async (args) => {
      try {
        return ok(
          await service.getGraphContext({
            taskId: args.task_id,
            depth: args.depth ?? 1,
            maxNodes: args.max_nodes,
            maxChars: args.max_chars,
          })
        );
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.registerTool(
    "create_task",
    {
      description: "Create a new task in the HiveMD cloud vault.",
      inputSchema: {
        title: z.string().min(1),
        objective: z.string().min(1),
        complexity: TaskComplexitySchema.optional(),
        cluster: z.string().nullable().optional(),
        depends_on: z.array(z.string()).optional(),
        related_docs: z.array(z.string()).optional(),
        evidence_required: z.array(EvidenceRequirementSchema).optional(),
        preferred_model: z.string().nullable().optional(),
        agent_id: z.string().optional(),
        scope: z
          .array(z.string().min(1))
          .max(50)
          .optional()
          .describe(
            "Repo paths or globs this task will modify. While claimed, no other task with an overlapping scope can be claimed."
          ),
      },
    },
    async (args) => {
      try {
        assertWrite();
        return ok(
          await service.createTask({
            scope: args.scope,
            title: args.title,
            objective: args.objective,
            complexity: args.complexity,
            cluster: args.cluster,
            dependsOn: args.depends_on,
            relatedDocs: args.related_docs,
            evidenceRequired: args.evidence_required,
            preferredModel: args.preferred_model,
            agentId: args.agent_id,
          })
        );
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.registerTool(
    "handoff_task",
    {
      description: "Handoff a claimed task back to ready or review.",
      inputSchema: {
        task_id: z.string().min(1),
        agent_id: z.string().min(1).optional(),
        next_complexity: TaskComplexitySchema.optional(),
        notes: z.string().min(1),
        target_status: z.enum(["ready", "review"]).optional(),
      },
    },
    async (args) => {
      try {
        assertWrite();
        return ok(
          await service.handoffTask({
            taskId: args.task_id,
            agentId: args.agent_id,
            nextComplexity: args.next_complexity,
            notes: args.notes,
            targetStatus: args.target_status,
          })
        );
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.registerTool(
    "complete_task",
    {
      description: "Validate evidence and complete a task.",
      inputSchema: {
        task_id: z.string().min(1),
        agent_id: z.string().min(1).optional(),
        resolved_model: z.string().nullable().optional(),
        evidence: EvidencePayloadSchema,
      },
    },
    async (args) => {
      try {
        assertWrite();
        return ok(
          await service.completeTask({
            taskId: args.task_id,
            agentId: args.agent_id,
            resolvedModel: args.resolved_model,
            evidence: args.evidence,
          })
        );
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.registerTool(
    "list_tasks",
    {
      description: "List tasks in the workspace.",
      inputSchema: {
        status: TaskStatusSchema.optional(),
        complexity: TaskComplexitySchema.optional(),
        cluster: z.string().min(1).optional(),
        assignee: z.string().min(1).optional(),
      },
    },
    async (args) => {
      try {
        return ok({
          tasks: await service.listTasks({
            status: args.status,
            complexity: args.complexity,
            clusterSlug: args.cluster,
            assignee: args.assignee,
          }),
        });
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.registerTool(
    "get_task",
    {
      description:
        "Read a single task by id (e.g. TASK-001): structured fields, Markdown, checkpoints, and linked GitHub pull requests.",
      inputSchema: { task_id: z.string().min(1) },
    },
    async (args) => {
      try {
        return ok(await service.getTask(args.task_id));
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.registerTool(
    "report_progress",
    {
      description: "Save a checkpoint for your active lease. Use task.claimedAt from the claim response. Include the agent checkout's branch, commit and dirty state when available.",
      inputSchema: ReportProgressToolSchema.shape,
    },
    async (args) => {
      try {
        assertWrite();
        return ok({ checkpoint: await service.reportProgress(args) });
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.registerTool(
    "link_task_pull_request",
    {
      description: "Attach an open GitHub pull request and hand the task off to Review. Use the active claim timestamp and agent ID. Set move_to_review=false for a reference link.",
      inputSchema: LinkTaskPullRequestSchema.shape,
    },
    async (args) => {
      try {
        assertWrite();
        return ok(await service.linkPullRequest(args));
      } catch (error) {
        return fail(error);
      }
    }
  );

  server.registerTool(
    "get_task_pull_request",
    {
      description: "Read GitHub status, CI checks and changed files for a pull request already linked to a task. Get its link ID from get_task.",
      inputSchema: { task_id: z.string().trim().min(1).max(64), link_id: z.string().uuid() },
      annotations: { readOnlyHint: true },
    },
    async (args) => {
      try {
        const details = await service.getPullRequestDetails(args.task_id, args.link_id);
        if (!details) throw new Error("Pull request link not found for this task.");
        return ok(details);
      } catch (error) {
        return fail(error);
      }
    }
  );

  server.registerTool(
    "verify_remote_commit",
    {
      description: "Check whether a checkpoint commit is on its shared GitHub branch and save the result and check time for the next agent. This does not check the next agent's repository access.",
      inputSchema: { task_id: z.string().trim().min(1).max(64), checkpoint_id: z.string().uuid() },
    },
    async (args) => {
      try {
        assertWrite();
        const result = await service.verifyRemoteCommit(args.task_id, args.checkpoint_id, true, actor);
        if (!result) throw new Error("Checkpoint not found for this task.");
        return ok(result);
      } catch (error) { return fail(error); }
    }
  );

  server.registerTool(
    "resume_task",
    {
      description: "Claim a specific task and read its checkpoint. Continue in your own Git checkout after verifying the checkpoint commit or local edits.",
      inputSchema: ResumeTaskToolSchema.shape,
    },
    async (args) => {
      try {
        assertWrite();
        return ok(await service.resumeTask(args));
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.registerTool(
    "renew_lease",
    {
      description:
        "Heartbeat: extend the lease on a claimed/in-progress task you hold. Fails if not held by agent_id or already expired.",
      inputSchema: {
        task_id: z.string().min(1),
        agent_id: z.string().min(1).optional(),
      },
    },
    async (args) => {
      try {
        assertWrite();
        return ok(
          await service.renewTaskLease({
            taskId: args.task_id,
            agentId: args.agent_id,
          })
        );
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.registerTool(
    "recommend_model",
    {
      description:
        "Recommend the model for a task (by task_id) or complexity, and whether current_model may claim it. Read-only.",
      inputSchema: {
        task_id: z.string().min(1).optional(),
        complexity: z.enum(["low", "medium", "high"]).optional(),
        current_model: z.string().min(1).optional(),
      },
    },
    async (args) => {
      try {
        return ok(
          await service.recommendModel({
            taskId: args.task_id,
            complexity: args.complexity,
            currentModel: args.current_model,
          })
        );
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.registerTool(
    "release_task_lock",
    {
      description: "Release a claimed task lock back to ready.",
      inputSchema: {
        task_id: z.string().min(1),
        agent_id: z.string().min(1).optional(),
      },
    },
    async (args) => {
      try {
        assertWrite();
        return ok(await service.releaseTaskLock(args.task_id, args.agent_id));
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.registerTool(
    "list_vault_tree",
    {
      description: "List all Markdown files and folders in the cloud vault.",
      inputSchema: {},
    },
    async () => {
      try {
        return ok({ tree: await service.listVaultTree() });
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.registerTool(
    "search_vault_notes",
    {
      description: "Search across all Markdown notes in the cloud vault.",
      inputSchema: { query: z.string().min(1) },
    },
    async (args) => {
      try {
        return ok({
          query: args.query,
          results: await service.searchVaultContent(args.query),
        });
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.registerTool(
    "read_vault_note",
    {
      description: "Read a Markdown note by path or slug.",
      inputSchema: { path_or_slug: z.string().min(1) },
    },
    async (args) => {
      try {
        return ok(await service.readVaultNoteByPathOrSlug(args.path_or_slug));
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.registerTool(
    "write_vault_note",
    {
      description: "Write a knowledge/ or clusters/ Markdown note.",
      inputSchema: {
        rel_path: z.string().min(1),
        content: z.string(),
        agent_id: z.string().min(1).optional(),
      },
    },
    async (args) => {
      try {
        assertWrite();
        return ok(
          await service.writeAgentVaultNote({
            relPath: args.rel_path,
            content: args.content,
            agentId: args.agent_id,
          })
        );
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.registerResource(
    "vault-note",
    new ResourceTemplate("hivemark://vault/note/{slug}", { list: undefined }),
    {
      title: "HiveMD Cloud Vault Note",
      description: "Read a cloud vault note by slug",
      mimeType: "text/markdown",
    },
    async (uri, { slug }) => {
      const note = await service.readVaultNoteByPathOrSlug(String(slug ?? ""));
      return {
        contents: [
          { uri: uri.href, mimeType: "text/markdown", text: note.content },
        ],
      };
    }
  );

  server.registerPrompt(
    "next-task",
    {
      title: "HiveMD /next-hivemd Task Workflow",
      description: "Claim or resume a task, save checkpoints, and complete it with evidence.",
      argsSchema: { current_model: z.string().min(1).optional(), cluster: z.string().optional() },
    },
    (args) => ({
      messages: [{ role: "user", content: { type: "text", text: buildNextTaskPrompt(args) } }],
    })
  );

  return server;
}

export default {
  async scheduled(_controller: unknown, env: Env): Promise<void> {
    const pushConfigured = Boolean(env.HIVEMD_VAPID_PUBLIC_KEY && env.HIVEMD_VAPID_PRIVATE_KEY && env.HIVEMD_VAPID_SUBJECT);
    const recoveryConfigured = Boolean(env.HIVEMD_GITHUB_WEBHOOK_SECRET) && isGitHubRecoveryConfigured({ repository: env.HIVEMD_GITHUB_REPOSITORY, hookId: env.HIVEMD_GITHUB_WEBHOOK_ID, token: env.HIVEMD_GITHUB_WEBHOOK_TOKEN });
    if (!pushConfigured && !recoveryConfigured) return;
    const service = new CloudHivemarkService(env.DB, env.VAULT_ASSETS, env.HIVEMARK_WORKSPACE_SLUG ?? "team", env.HIVEMARK_WORKSPACE_NAME ?? "HiveMD Cloud Team");
    await service.initialize();
    const activeStaticSubjects = await Promise.all([env.HIVEMARK_ADMIN_TOKEN && `admin_token:${await sha256Hex(env.HIVEMARK_ADMIN_TOKEN.trim())}`, env.HIVEMARK_AGENT_API_TOKEN && `agent_token:${await sha256Hex(env.HIVEMARK_AGENT_API_TOKEN.trim())}`]);
    const results = await Promise.allSettled([
      recoveryConfigured ? recoverGitHubDeliveries(env.DB, service.getWorkspace().id, { repository: env.HIVEMD_GITHUB_REPOSITORY, hookId: env.HIVEMD_GITHUB_WEBHOOK_ID, token: env.HIVEMD_GITHUB_WEBHOOK_TOKEN }) : Promise.resolve(),
      enqueueAndDeliver(env.DB, service.getWorkspace().id, { publicKey: env.HIVEMD_VAPID_PUBLIC_KEY, privateKey: env.HIVEMD_VAPID_PRIVATE_KEY, subject: env.HIVEMD_VAPID_SUBJECT, activeStaticSubjects: activeStaticSubjects.filter((value): value is string => Boolean(value)) }),
    ]);
    if (results.some((result) => result.status === "rejected")) throw new Error("A scheduled delivery task failed.");
  },
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname;

    if (!pathname.startsWith("/api")) {
      if (env.ASSETS) {
        return env.ASSETS.fetch(request);
      }
      return new Response("Not Found", { status: 404 });
    }

    const allowedOrigins = (env.HIVEMARK_CORS_ORIGINS ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const reqOrigin = request.headers.get("origin");
    const corsOrigin =
      reqOrigin && allowedOrigins.includes(reqOrigin) ? reqOrigin : null;
    const withCors = (res: Response): Response => {
      if (!corsOrigin) return res;
      const headers = new Headers(res.headers);
      headers.set("Access-Control-Allow-Origin", corsOrigin);
      headers.set("Access-Control-Allow-Credentials", "true");
      headers.set("Vary", "Origin");
      return new Response(res.body, {
        status: res.status,
        statusText: res.statusText,
        headers,
      });
    };

    if (request.method === "OPTIONS") {
      return withCors(
        new Response(null, {
          status: 204,
          headers: {
            "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
            "Access-Control-Allow-Headers": "Authorization,Content-Type",
            "Access-Control-Max-Age": "86400",
          },
        })
      );
    }

    return withCors(await handleApiRequest(request, env, url, pathname));
  },
};

async function handleApiRequest(
  request: Request,
  env: Env,
  url: URL,
  pathname: string
): Promise<Response> {
  {
    const withCors = (res: Response): Response => res;

    const adminToken = env.HIVEMARK_ADMIN_TOKEN?.trim();
    if (!adminToken || adminToken.length < 32) {
      return jsonResponse(
        {
          error: "ConfigurationError",
          message:
            "Worker misconfigured: HIVEMARK_ADMIN_TOKEN secret (>=32 chars) is required.",
        },
        503
      );
    }

    const clientIp =
      request.headers.get("cf-connecting-ip") ||
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      "unknown";
    if (isRateLimitedAuth(clientIp)) {
      return jsonResponse(
        { error: "TooManyRequests", message: "Too many failed attempts." },
        429,
        { "Retry-After": "60" }
      );
    }

    const service = new CloudHivemarkService(
      env.DB,
      env.VAULT_ASSETS,
      env.HIVEMARK_WORKSPACE_SLUG ?? "team",
      env.HIVEMARK_WORKSPACE_NAME ?? "HiveMD Cloud Team",
      { repository: env.HIVEMD_GITHUB_REPOSITORY, token: env.HIVEMD_GITHUB_TOKEN }
    );
    await service.initialize();
    const workspace = service.getWorkspace();
    if (pathname === "/api/webhooks/github" && request.method === "POST") {
      return handleGitHubWebhook(request, env.DB, workspace.id, env.HIVEMD_GITHUB_REPOSITORY, env.HIVEMD_GITHUB_WEBHOOK_SECRET);
    }
    const principal = await resolvePrincipal(request, env, service);

    // Public endpoints
    if (pathname === "/api/health" && request.method === "GET") {
      if (!principal) {
        return jsonResponse({ status: "ok", dialect: "d1", authMode: "token" });
      }
      return jsonResponse({
        status: "ok",
        dialect: "d1",
        authMode: "token",
        workspace: { id: workspace.id, slug: workspace.slug, name: workspace.name },
        wsClients: 0,
      });
    }

    if (pathname === "/api/auth/me" && request.method === "GET") {
      return jsonResponse({
        authenticated: Boolean(principal),
        authMode: "token",
        role: principal?.role ?? null,
        subject: principal?.subject ?? null,
      });
    }

    if (pathname === "/api/auth/session" && request.method === "POST") {
      const body = (await request.json().catch(() => ({}))) as { token?: string };
      const rawToken = typeof body.token === "string" ? body.token.trim() : "";
      const fakeReq = new Request(request.url, {
        headers: { Authorization: `Bearer ${rawToken}` },
      });
      const matched = await resolvePrincipal(fakeReq, env, service);
      if (!matched) {
        recordAuthFailure(clientIp);
        return jsonResponse(
          { error: "Unauthorized", message: "Invalid workspace token" },
          401
        );
      }
      const cookieVal = await createSessionCookie(rawToken, adminToken);
      const secureFlag = url.protocol === "https:" ? "; Secure" : "";
      return jsonResponse(
        {
          authenticated: true,
          authMode: "token",
          role: matched.role,
          subject: matched.subject,
        },
        200,
        {
          "Set-Cookie": `${SESSION_COOKIE_NAME}=${encodeURIComponent(cookieVal)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800${secureFlag}`,
        }
      );
    }

    if (pathname === "/api/auth/session" && request.method === "DELETE") {
      const secureFlag = url.protocol === "https:" ? "; Secure" : "";
      return jsonResponse({ authenticated: false }, 200, {
        "Set-Cookie": `${SESSION_COOKIE_NAME}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secureFlag}`,
      });
    }

    if (!principal) {
      recordAuthFailure(clientIp);
      return jsonResponse(
        { error: "Unauthorized", message: "Missing or invalid credentials" },
        401
      );
    }

    const isMutation = !["GET", "HEAD", "OPTIONS"].includes(request.method);
    if (principal.authVia === "cookie" && isMutation) {
      const origin = request.headers.get("origin");
      const secFetch = request.headers.get("sec-fetch-site");
      let originMatchesHost = false;
      if (origin) {
        try {
          originMatchesHost = new URL(origin).host === url.host;
        } catch {
          originMatchesHost = false;
        }
      }
      const sameOrigin = secFetch === "same-origin" || originMatchesHost;
      if (!sameOrigin) {
        return jsonResponse(
          { error: "Forbidden", message: "CSRF origin check failed" },
          403
        );
      }
    }

    // MCP Streamable HTTP uses POST even for read-only tools; viewer write attempts are enforced inside createWorkerMcpServer
    const minRole: WorkspaceRole =
      pathname === "/api/mcp" || pathname === "/api/push/subscription" || pathname === "/api/push/check" || pathname === "/api/push/test" || !isMutation ? "viewer" : "agent";
    if ((ROLE_RANK[principal.role] ?? -1) < ROLE_RANK[minRole]) {
      return withCors(
        jsonResponse(
          { error: "Forbidden", message: "Insufficient role permissions" },
          403
        )
      );
    }

    try {
      const pushSubject = pathname.startsWith("/api/push/")
        ? principal.tokenId ? `token:${principal.tokenId}` : `${principal.mode}:${await sha256Hex((principal.mode === "admin_token" ? env.HIVEMARK_ADMIN_TOKEN : env.HIVEMARK_AGENT_API_TOKEN)?.trim() ?? "")}`
        : "";
      if (pathname === "/api/integrations/health" && request.method === "GET") {
        if (principal.role !== "admin") return jsonResponse({ message: "Administrator access required." }, 403);
        await ensureGitHubRecoveryTables(env.DB);
        const repository = env.HIVEMD_GITHUB_REPOSITORY?.trim() ?? "";
        const validRepository = /^[a-z\d][a-z\d-]{0,38}\/[a-z\d_.-]{1,100}$/i.test(repository) && ![".", ".."].includes(repository.split("/")[1] ?? "");
        let repositoryAccess: "ok" | "error" | "not_checked" = "not_checked";
        if (validRepository) {
          try {
            const headers: Record<string, string> = { Accept: "application/vnd.github+json", "User-Agent": "HiveMD", "X-GitHub-Api-Version": "2022-11-28" };
            if (env.HIVEMD_GITHUB_TOKEN) headers.Authorization = `Bearer ${env.HIVEMD_GITHUB_TOKEN}`;
            const response = await fetch(`https://api.github.com/repos/${repository}`, { headers, redirect: "error", signal: AbortSignal.timeout(5000) });
            repositoryAccess = response.ok ? "ok" : "error";
          } catch { repositoryAccess = "error"; }
        }
        const last = await env.DB.prepare("SELECT MAX(received_at) AS received_at FROM github_webhook_events WHERE workspace_id = ? AND lower(repository) = ?").bind(workspace.id, repository.toLowerCase()).first<{ received_at: number | null }>();
        const recoveryConfigured = Boolean(env.HIVEMD_GITHUB_WEBHOOK_SECRET) && isGitHubRecoveryConfigured({ repository, hookId: env.HIVEMD_GITHUB_WEBHOOK_ID, token: env.HIVEMD_GITHUB_WEBHOOK_TOKEN });
        const source = `${repository.toLowerCase()}:${env.HIVEMD_GITHUB_WEBHOOK_ID ?? ""}`;
        const scan = recoveryConfigured ? await env.DB.prepare("SELECT last_status, last_checked_at FROM github_webhook_scan WHERE workspace_id = ? AND source = ?").bind(workspace.id, source).first<{ last_status: number | null; last_checked_at: number | null }>() : null;
        return jsonResponse({
          platform: "cloudflare",
          repository: { configured: validRepository, access: repositoryAccess },
          webhook: { configured: validRepository && Boolean(env.HIVEMD_GITHUB_WEBHOOK_SECRET), lastReceivedAt: last?.received_at ? new Date(last.received_at).toISOString() : null },
          recovery: { configured: recoveryConfigured, lastStatus: scan?.last_status ?? null, lastCheckedAt: scan?.last_checked_at ? new Date(scan.last_checked_at).toISOString() : null },
          push: { configured: Boolean(env.HIVEMD_VAPID_PUBLIC_KEY && env.HIVEMD_VAPID_PRIVATE_KEY && env.HIVEMD_VAPID_SUBJECT) },
          checkedAt: new Date().toISOString(),
        });
      }
      if (pathname === "/api/push/config" && request.method === "GET") {
        const configured = Boolean(env.HIVEMD_VAPID_PUBLIC_KEY && env.HIVEMD_VAPID_PRIVATE_KEY && env.HIVEMD_VAPID_SUBJECT);
        return jsonResponse({ publicKey: configured ? env.HIVEMD_VAPID_PUBLIC_KEY : null });
      }
      if (pathname === "/api/push/status" && request.method === "GET") {
        await ensurePushTables(env.DB);
        const row = await env.DB.prepare(`SELECT COUNT(*) AS pending, SUM(CASE WHEN j.attempts > 0 THEN 1 ELSE 0 END) AS retrying, MIN(j.next_at) AS next_retry, MAX(j.last_error) AS example_error
          FROM push_jobs j JOIN push_subscriptions s ON s.id = j.subscription_id
          WHERE j.workspace_id = ? AND s.subject = ? AND j.delivered_at IS NULL`).bind(workspace.id, pushSubject).first<{ pending: number; retrying: number | null; next_retry: number | null; example_error: string | null }>();
        const webhookRecoveryConfigured = Boolean(env.HIVEMD_GITHUB_WEBHOOK_SECRET) && isGitHubRecoveryConfigured({ repository: env.HIVEMD_GITHUB_REPOSITORY, hookId: env.HIVEMD_GITHUB_WEBHOOK_ID, token: env.HIVEMD_GITHUB_WEBHOOK_TOKEN });
        let webhookPending = 0;
        let webhookLastStatus: number | null = null;
        if (webhookRecoveryConfigured) {
          await ensureGitHubRecoveryTables(env.DB);
          const source = `${env.HIVEMD_GITHUB_REPOSITORY!.trim().toLowerCase()}:${env.HIVEMD_GITHUB_WEBHOOK_ID}`;
          const webhook = await env.DB.prepare("SELECT COUNT(*) AS count FROM github_webhook_retries WHERE workspace_id = ? AND source = ?").bind(workspace.id, source).first<{ count: number }>();
          webhookPending = webhook?.count ?? 0;
          const scan = await env.DB.prepare("SELECT last_status FROM github_webhook_scan WHERE workspace_id = ? AND source = ?").bind(workspace.id, source).first<{ last_status: number | null }>();
          webhookLastStatus = scan?.last_status ?? null;
        }
        return jsonResponse({ pending: row?.pending ?? 0, retrying: row?.retrying ?? 0, nextRetryAt: row?.next_retry ? new Date(row.next_retry).toISOString() : null, exampleError: row?.example_error ?? null, webhookRecoveryConfigured, webhookPending, webhookLastStatus });
      }
      if (pathname === "/api/push/test" && request.method === "POST") {
        if (!env.HIVEMD_VAPID_PUBLIC_KEY || !env.HIVEMD_VAPID_PRIVATE_KEY || !env.HIVEMD_VAPID_SUBJECT) return jsonResponse({ message: "Background notifications are not configured." }, 503);
        const body = z.object({ endpoint: SubscriptionSchema.shape.endpoint }).parse(await request.json());
        await ensurePushTables(env.DB);
        const id = await subscriptionId(workspace.id, pushSubject, body.endpoint);
        const exists = await env.DB.prepare("SELECT id FROM push_subscriptions WHERE id = ? AND workspace_id = ? AND subject = ? AND vapid_public = ?").bind(id, workspace.id, pushSubject, env.HIVEMD_VAPID_PUBLIC_KEY).first();
        if (!exists) return jsonResponse({ message: "Background subscription is missing or expired. Enable it again." }, 404);
        const eventId = `test:${crypto.randomUUID()}`;
        const now = Date.now();
        const inserted = await env.DB.prepare(`INSERT INTO push_jobs (event_id, subscription_id, workspace_id, task_id, reason, next_at)
          SELECT ?, id, workspace_id, '', 'test', ? FROM push_subscriptions s WHERE s.id = ? AND s.workspace_id = ? AND s.subject = ? AND s.vapid_public = ?
          AND NOT EXISTS (SELECT 1 FROM push_jobs j WHERE j.subscription_id = s.id AND j.reason = 'test' AND (j.delivered_at IS NULL OR j.delivered_at > ?))`)
          .bind(eventId, now, id, workspace.id, pushSubject, env.HIVEMD_VAPID_PUBLIC_KEY, now - 30000).run();
        if (!inserted.meta?.changes) return jsonResponse({ message: "A test is already pending or was recently sent. Try again later." }, 429);
        return jsonResponse({ id: eventId, status: "queued" }, 202);
      }
      if (pathname === "/api/push/test" && request.method === "GET") {
        const eventId = url.searchParams.get("id") ?? "";
        if (!/^test:[0-9a-f-]{36}$/i.test(eventId)) return jsonResponse({ message: "Invalid test ID." }, 400);
        await ensurePushTables(env.DB);
        const job = await env.DB.prepare(`SELECT j.delivered_at, j.attempts, j.next_at, j.last_error FROM push_jobs j JOIN push_subscriptions s ON s.id = j.subscription_id WHERE j.event_id = ? AND j.reason = 'test' AND j.workspace_id = ? AND s.subject = ?`).bind(eventId, workspace.id, pushSubject).first<{ delivered_at: number | null; attempts: number; next_at: number; last_error: string | null }>();
        if (!job) return jsonResponse({ message: "Test not found or subscription expired." }, 404);
        return jsonResponse({ status: job.delivered_at ? "accepted" : job.attempts > 0 ? "retrying" : "queued", attempts: job.attempts, nextRetryAt: job.attempts > 0 && !job.delivered_at ? new Date(job.next_at).toISOString() : null, acceptedAt: job.delivered_at ? new Date(job.delivered_at).toISOString() : null, error: job.last_error });
      }
      if (pathname === "/api/push/check" && request.method === "POST") {
        const body = z.object({ endpoint: SubscriptionSchema.shape.endpoint }).parse(await request.json());
        await ensurePushTables(env.DB);
        const id = await subscriptionId(workspace.id, pushSubject, body.endpoint);
        const found = await env.DB.prepare("SELECT id FROM push_subscriptions WHERE id = ? AND workspace_id = ? AND subject = ? AND vapid_public = ?").bind(id, workspace.id, pushSubject, env.HIVEMD_VAPID_PUBLIC_KEY ?? "").first();
        return jsonResponse({ registered: Boolean(found) });
      }
      if (pathname === "/api/push/subscription" && request.method === "POST") {
        if (!env.HIVEMD_VAPID_PUBLIC_KEY || !env.HIVEMD_VAPID_PRIVATE_KEY || !env.HIVEMD_VAPID_SUBJECT) return jsonResponse({ message: "Background notifications are not configured." }, 503);
        const input = SubscriptionSchema.parse(await request.json());
        if (!await validSubscriptionKey(input.keys.p256dh)) return jsonResponse({ message: "Invalid push subscription key." }, 400);
        await saveSubscription(env.DB, workspace.id, pushSubject, input, env.HIVEMD_VAPID_PUBLIC_KEY);
        return jsonResponse({ saved: true });
      }
      if (pathname === "/api/push/subscription" && request.method === "DELETE") {
        const body = z.object({ endpoint: SubscriptionSchema.shape.endpoint }).parse(await request.json());
        await deleteSubscription(env.DB, workspace.id, pushSubject, body.endpoint);
        return jsonResponse({ deleted: true });
      }
      if (pathname === "/api/notifications" && request.method === "GET") {
        const logs = await service.getRepository().listLogs(workspace.id, { action: "task.github_webhook", limit: 500 });
        const entries = logs.flatMap((log) => {
          if (!log.taskId) return [];
          const details = log.payload.details;
          if (!details || typeof details !== "object" || Array.isArray(details)) return [];
          const value = details as Record<string, unknown>;
          const event = log.payload.event;
          const action = log.payload.action;
          const failed = value.conclusion === "failure" || value.conclusion === "timed_out" || value.status === "failure" || value.status === "error";
          const needsReview = (event === "pull_request" && action === "review_requested") || (event === "pull_request_review" && value.review === "changes_requested");
          const reason = failed ? "ci" : needsReview ? "review" : null;
          if (!reason) return [];
          return [{ id: log.id, workspaceId: workspace.id, taskId: log.taskId, reason, createdAt: log.createdAt.toISOString() }];
        });
        return jsonResponse({ workspaceId: workspace.id, notifications: entries });
      }

      // Token Management (Admin only)
      if (pathname === "/api/auth/tokens") {
        if (principal.role !== "admin") {
          return withCors(jsonResponse({ error: "Forbidden", message: "Admin only" }, 403));
        }
        if (request.method === "GET") {
          const tokens = await service.repo.listWorkspaceTokens(workspace.id);
          return withCors(jsonResponse({ tokens }));
        }
        if (request.method === "POST") {
          const body = CreateTokenBodySchema.parse(await request.json());
          const roleTag = body.role === "viewer" ? "view" : body.role;
          const randBytes = new Uint8Array(24);
          crypto.getRandomValues(randBytes);
          const secret = btoa(String.fromCharCode(...randBytes))
            .replace(/\+/g, "-")
            .replace(/\//g, "_")
            .replace(/=+$/, "");
          const rawToken = `hmd_${roleTag}_${secret}`;
          const record = await service.repo.createWorkspaceToken({
            workspaceId: workspace.id,
            name: body.name,
            tokenPrefix: rawToken.slice(0, 14),
            tokenHash: await sha256Hex(rawToken),
            role: body.role,
            createdBy: principal.subject,
            expiresAt:
              typeof body.expiresInDays === "number"
                ? new Date(Date.now() + body.expiresInDays * 86_400_000)
                : null,
          });
          return withCors(jsonResponse({ token: record, rawToken }));
        }
      }

      if (pathname.startsWith("/api/auth/tokens/") && request.method === "DELETE") {
        if (principal.role !== "admin") {
          return jsonResponse({ error: "Forbidden", message: "Admin only" }, 403);
        }
        const id = decodeURIComponent(pathname.slice("/api/auth/tokens/".length));
        const ok = await service.repo.revokeWorkspaceToken(workspace.id, id);
        return ok
          ? jsonResponse({ revoked: true, id })
          : jsonResponse({ error: "NotFound" }, 404);
      }

      // Remote MCP Streamable HTTP
      if (pathname === "/api/mcp") {
        const transport = new WebStandardStreamableHTTPServerTransport({
          sessionIdGenerator: undefined,
        });
        const mcpServer = createWorkerMcpServer(
          service,
          principal.role === "viewer",
          principal.subject
        );
        await mcpServer.connect(transport);
        return await transport.handleRequest(request);
      }

      if (pathname === "/api/system/version" && request.method === "GET") {
        return withCors(
          jsonResponse({
            currentVersion: "0.2.0",
            latestVersion: null,
            updateAvailable: false,
            source: "worker",
            checkedAt: new Date().toISOString(),
          })
        );
      }

      // Tasks, Graph, Models, Logs, Vault REST endpoints
      if (pathname === "/api/tasks/review-status" && request.method === "GET") {
        const taskIds = ReviewTaskIdsSchema.parse(url.searchParams.get("tasks"));
        return withCors(jsonResponse({ reviews: await service.listTaskReviews(taskIds) }));
      }
      if (pathname === "/api/tasks" && request.method === "GET") {
        const statusParam = url.searchParams.get("status");
        const complexityParam = url.searchParams.get("complexity");
        const clusterParam = url.searchParams.get("cluster");
        const assigneeParam = url.searchParams.get("assignee");

        const filter = {
          status: statusParam ? TaskStatusSchema.parse(statusParam) : undefined,
          complexity: complexityParam
            ? TaskComplexitySchema.parse(complexityParam)
            : undefined,
          clusterSlug: clusterParam ? normalizeSlug(clusterParam) : undefined,
          assignee: assigneeParam || undefined,
        };
        const tasks = await (url.searchParams.get("attention") === "1" ? service.listBoardTasks(filter) : service.listTasks(filter));
        const countsByStatus: Record<string, number> = {
          backlog: 0,
          ready: 0,
          claimed: 0,
          in_progress: 0,
          review: 0,
          done: 0,
        };
        for (const t of tasks) {
          countsByStatus[t.status] = (countsByStatus[t.status] ?? 0) + 1;
        }
        return jsonResponse({ tasks, countsByStatus });
      }
      if (pathname === "/api/tasks" && request.method === "POST") {
        const body = CreateTaskBodySchema.parse(await request.json());
        return withCors(jsonResponse(await service.createTask(body), 201));
      }
      if (pathname === "/api/tasks/claim" && request.method === "POST") {
        const body = ClaimTaskBodySchema.parse(await request.json());
        return withCors(
          jsonResponse(
            await service.claimNextTask({
              agentId: body.agentId,
              currentModel: body.currentModel ?? "auto",
              skills: body.skills,
              clusterSlug: body.cluster ?? body.clusterSlug,
              taskId: body.taskId,
            })
          )
        );
      }
      const taskActionMatch = pathname.match(
        /^\/api\/tasks\/([^/]+)\/(handoff|complete|release-lock|renew-lease)$/
      );
      if (taskActionMatch && request.method === "POST") {
        const id = decodeURIComponent(taskActionMatch[1]!);
        const action = taskActionMatch[2]!;
        const rawBody = await request.json().catch(() => ({}));
        if (action === "handoff") {
          const body = HandoffTaskBodySchema.parse(rawBody);
          return withCors(
            jsonResponse(
              await service.handoffTask({
                taskId: id,
                ...body,
                force: principal.role === "admin",
              })
            )
          );
        }
        if (action === "complete") {
          const body = CompleteTaskBodySchema.parse(rawBody);
          return withCors(
            jsonResponse(
              await service.completeTask({
                taskId: id,
                ...body,
                force: principal.role === "admin",
              })
            )
          );
        }
        if (action === "renew-lease") {
          const body = RenewLeaseBodySchema.parse(rawBody);
          return withCors(
            jsonResponse(
              await service.repo.renewLease({
                workspaceId: workspace.id,
                taskId: id,
                agentId: body.agentId?.trim() || principal.subject,
                leaseTtlMinutes: 30,
              })
            )
          );
        }
        return withCors(
          jsonResponse(await service.releaseTaskLock(id, principal.subject))
        );
      }
      const pullRequestMatch = pathname.match(/^\/api\/tasks\/([^/]+)\/pull-requests\/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})(\/status)?$/i);
      if (pullRequestMatch && request.method === "GET") {
        const taskId = decodeURIComponent(pullRequestMatch[1]!);
        const linkId = pullRequestMatch[2]!;
        const details = pullRequestMatch[3]
          ? await service.getPullRequestSnapshot(taskId, linkId, url.searchParams.get("refresh") === "1")
          : await service.getPullRequestDetails(taskId, linkId);
        return withCors(jsonResponse(details ?? { error: "NotFound" }, details ? 200 : 404));
      }
      const remoteCheckpoint = pathname.match(/^\/api\/tasks\/([^/]+)\/checkpoints\/([^/]+)\/remote$/);
      if ((request.method === "GET" || request.method === "POST") && remoteCheckpoint) {
        const checkpointId = z.string().uuid().safeParse(remoteCheckpoint[2]);
        const result = checkpointId.success
          ? await service.verifyRemoteCommit(decodeURIComponent(remoteCheckpoint[1]!), checkpointId.data, request.method === "POST", principal.subject)
          : null;
        return withCors(jsonResponse(result ?? { error: "NotFound" }, result ? 200 : 404));
      }

      if (pathname.startsWith("/api/tasks/") && request.method === "GET") {
        const id = decodeURIComponent(pathname.slice("/api/tasks/".length)).toUpperCase();
        const task = await service.repo.getTask(workspace.id, id);
        if (!task) return withCors(jsonResponse({ error: "NotFound" }, 404));
        const dependencies = await service.repo.getTaskDependencies(workspace.id, id);
        const relPath = `tasks/${task.id}.md`;
        const file = await service.repo.getVaultFile(workspace.id, relPath);
        return withCors(
          jsonResponse({
            task,
            dependencies,
            relPath,
            markdown: file?.content ?? null,
            ...await service.getTaskActivity(task.id),
            scope: file
              ? parseTaskScope(parseMarkdownDocument(file.content, relPath).frontmatter)
              : [],
          })
        );
      }
      if (pathname.startsWith("/api/tasks/") && request.method === "DELETE") {
        if (principal.role !== "admin") {
          return withCors(jsonResponse({ error: "Forbidden", message: "Admin only" }, 403));
        }
        const id = decodeURIComponent(pathname.slice("/api/tasks/".length)).toUpperCase();
        const existing = await service.repo.getTask(workspace.id, id);
        if (!existing) return withCors(jsonResponse({ error: "NotFound" }, 404));
        const relPath = `tasks/${id}.md`;
        await service.repo.deleteVaultFile(workspace.id, relPath);
        await service.repo.deleteNodeByRelPath(workspace.id, relPath);
        await service.repo.appendLog({
          workspaceId: workspace.id,
          taskId: id,
          agentId: principal.subject,
          action: "task.deleted",
          payload: { title: existing.title, previousStatus: existing.status },
        });
        return withCors(jsonResponse({ deleted: true, taskId: id, relPath }));
      }

      if (pathname.startsWith("/api/graph/subgraph/") && request.method === "GET") {
        const taskId = decodeURIComponent(
          pathname.slice("/api/graph/subgraph/".length)
        );
        const depth = url.searchParams.get("depth") === "2" ? 2 : 1;
        return withCors(
          jsonResponse(
            await service.getGraphContext({
              taskId,
              depth,
            })
          )
        );
      }

      if (pathname === "/api/graph" && request.method === "GET") {
        const [nodes, edges] = await Promise.all([
          service.repo.listNodes(workspace.id),
          service.repo.listEdges(workspace.id),
        ]);
        return jsonResponse({ nodes, edges });
      }

      if (pathname.startsWith("/api/nodes/") && request.method === "GET") {
        const slug = decodeURIComponent(pathname.slice("/api/nodes/".length));
        const note = await service.readVaultNoteByPathOrSlug(slug);
        return jsonResponse({ slug: note.slug, content: note.content });
      }

      if (pathname === "/api/models" && request.method === "GET") {
        return jsonResponse({ models: service.catalog });
      }

      if (pathname === "/api/models/sync" && request.method === "POST") {
        return jsonResponse({
          source: "bundled",
          count: service.catalog.length,
          models: service.catalog,
        });
      }

      if (pathname === "/api/logs" && request.method === "GET") {
        const limit = Number.parseInt(url.searchParams.get("limit") ?? "100", 10);
        const taskId = url.searchParams.get("taskId") ?? undefined;
        const agentId = url.searchParams.get("agentId") ?? undefined;
        const logs = await service.repo.listLogs(workspace.id, {
          taskId,
          agentId,
          limit: Number.isFinite(limit) ? limit : 100,
        });
        return jsonResponse({ logs });
      }

      if (pathname === "/api/vault/tree" && request.method === "GET") {
        return jsonResponse({
          vaultName: workspace.name,
          storage: "cloudflare-d1",
          tree: await service.listVaultTree(),
        });
      }

      if (pathname === "/api/vault/file") {
        if (request.method === "GET") {
          const p = url.searchParams.get("path") ?? "";
          return withCors(jsonResponse(await service.readVaultFile(p)));
        }
        if (request.method === "PUT" || request.method === "POST") {
          const body = WriteVaultFileBodySchema.parse(await request.json());
          if (
            body.relPath
              .trim()
              .replace(/\\/g, "/")
              .replace(/^\/+/, "")
              .toLowerCase()
              .startsWith("tasks/") &&
            principal.role === "agent"
          ) {
            return withCors(
              jsonResponse(
                { error: "Forbidden", message: "Agents cannot directly overwrite tasks/*.md" },
                403
              )
            );
          }
          return withCors(
            jsonResponse(
              await service.writeVaultFile(body.relPath, body.content, principal.subject)
            )
          );
        }
        if (request.method === "DELETE") {
          if (principal.role !== "admin") {
            return withCors(jsonResponse({ error: "Forbidden", message: "Admin only" }, 403));
          }
          const p = url.searchParams.get("path") ?? "";
          return withCors(jsonResponse(await service.deleteVaultFile(p)));
        }
      }

      if (pathname === "/api/vault/folder" && request.method === "POST") {
        const body = CreateVaultFolderBodySchema.parse(await request.json());
        return withCors(jsonResponse(await service.createVaultFolder(body.relPath), 201));
      }

      if (pathname === "/api/vault/rename" && request.method === "POST") {
        const body = RenameVaultFileBodySchema.parse(await request.json());
        return withCors(
          jsonResponse(
            await service.renameVaultFile(body.fromRelPath, body.toRelPath)
          )
        );
      }

      if (pathname === "/api/vault/search" && request.method === "GET") {
        const q = url.searchParams.get("q") ?? "";
        return jsonResponse({
          query: q,
          results: await service.searchVaultContent(q),
        });
      }

      if (pathname === "/api/vault/asset") {
        if (request.method === "POST") {
          const body = UploadVaultAssetBodySchema.parse(await request.json());
          return withCors(jsonResponse(await service.saveVaultAsset(body), 201));
        }
        if (request.method === "GET") {
          const p = url.searchParams.get("path") ?? "";
          const { bytes, mimeType } = await service.readVaultAsset(p);
          return new Response(bytes as BodyInit, {
            status: 200,
            headers: {
              "Content-Type": mimeType,
              "Content-Security-Policy": "default-src 'none'; sandbox",
              "X-Content-Type-Options": "nosniff",
              "Cache-Control": "private, max-age=3600",
            },
          });
        }
      }

      return withCors(
        jsonResponse({ error: "NotFound", message: `Unknown route: ${pathname}` }, 404)
      );
    } catch (error) {
      if (
        error instanceof VaultPathError ||
        error instanceof InvalidTransitionError
      ) {
        return withCors(
          jsonResponse({ error: error.name, message: error.message }, 400)
        );
      }
      if (error instanceof z.ZodError) {
        return withCors(
          jsonResponse(
            {
              error: "ValidationError",
              message: "Invalid request payload",
              issues: error.issues,
            },
            400
          )
        );
      }
      if (error instanceof SyntaxError) {
        return withCors(
          jsonResponse({ error: "BadRequest", message: "Invalid JSON body" }, 400)
        );
      }
      if (error instanceof EvidenceGateError) {
        return withCors(
          jsonResponse(
            { error: error.name, message: error.message, failures: error.failures },
            422
          )
        );
      }
      if (error instanceof CircularDependencyError) {
        return withCors(
          jsonResponse({ error: error.name, message: error.message }, 409)
        );
      }
      return withCors(
        jsonResponse(
          {
            error: "InternalServerError",
            message: "Internal Server Error",
          },
          500
        )
      );
    }
  }
}
