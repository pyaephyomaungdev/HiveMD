import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { access, readFile, stat } from "node:fs/promises";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import path from "node:path";
import { z } from "zod";
import {
  BUNDLED_MODEL_CATALOG,
  EvidencePayloadSchema,
  EvidenceRequirementSchema,
  TaskComplexitySchema,
  TaskStatusSchema,
  assertWithinVault,
  checkForUpdates,
  classifyModelTier,
  clearUpdateCheckCache,
  normalizeSlug,
  parseTaskDocument,
  syncModelCatalog,
} from "@hivemark/core";
import { handleHivemarkMcpHttpRequest } from "./http.js";
import {
  connectIdes,
  detectInstalledIdes,
  type IdeTargetId,
} from "./ide-connect.js";
import type { HivemarkService } from "./service.js";
import { resolveCurrentVersion } from "./version.js";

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
});

const ClaimTaskBodySchema = z.object({
  agentId: z.string().min(1).optional(),
  currentModel: z.string().min(1),
  skills: z.array(z.string()).optional(),
  cluster: z.string().optional(),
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

const ConnectIdesBodySchema = z.object({
  targets: z
    .array(
      z.enum([
        "antigravity",
        "claude-code",
        "cursor",
        "zcode",
        "codex",
        "gemini-cli",
        "opencode",
      ])
    )
    .optional(),
  scope: z.enum(["global", "project", "both"]).optional(),
  remoteUrl: z.string().optional(),
  token: z.string().optional(),
  remove: z.boolean().optional(),
});

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

const MAX_JSON_BODY_BYTES = 12 * 1024 * 1024;

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_JSON_BODY_BYTES) {
      throw new Error("Request body too large");
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  return JSON.parse(raw) as unknown;
}

function sendJson(
  res: ServerResponse,
  statusCode: number,
  payload: unknown
): void {
  const body = JSON.stringify(payload);
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(body);
}

function resolveWebDistDir(): string | null {
  const candidates = [
    path.join(import.meta.dirname, "web"),
    path.resolve(import.meta.dirname, "../../../apps/web/dist"),
    path.resolve(import.meta.dirname, "../../apps/web/dist"),
  ];
  for (const dir of candidates) {
    if (existsSync(path.join(dir, "index.html"))) {
      return dir;
    }
  }
  return null;
}

async function serveStaticFile(
  webDistDir: string | null,
  urlPath: string,
  res: ServerResponse
): Promise<void> {
  if (!webDistDir) {
    res.statusCode = 503;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.end(
      "HiveMD Web Dashboard assets not found. Run `pnpm --filter @hivemark/web build && node packages/cli/build.mjs`."
    );
    return;
  }

  const cleanPath = decodeURIComponent(urlPath.split("?")[0] ?? "/");
  const rel = cleanPath.replace(/^\/+/, "");
  const resolvedRoot = path.resolve(webDistDir);

  let targetPath = rel ? path.resolve(resolvedRoot, rel) : path.join(resolvedRoot, "index.html");
  if (
    targetPath !== resolvedRoot &&
    !targetPath.startsWith(`${resolvedRoot}${path.sep}`)
  ) {
    res.statusCode = 403;
    res.end("Forbidden");
    return;
  }

  let fileExists = false;
  try {
    const s = await stat(targetPath);
    fileExists = s.isFile();
  } catch {
    fileExists = false;
  }

  if (!fileExists) {
    targetPath = path.join(resolvedRoot, "index.html");
  }

  const ext = path.extname(targetPath).toLowerCase();
  const contentType = MIME_TYPES[ext] ?? "application/octet-stream";
  const content = await readFile(targetPath);
  res.statusCode = 200;
  res.setHeader("Content-Type", contentType);
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (ext !== ".html") {
    res.setHeader("Cache-Control", "public, max-age=3600");
  }
  res.end(content);
}

export interface LocalWebServerOptions {
  service: HivemarkService;
  host: string;
  port: number;
  repoRoot: string;
}

export async function startLocalWebServer(
  options: LocalWebServerOptions
): Promise<{ server: Server; port: number; webDistDir: string | null }> {
  const { service, host, repoRoot } = options;
  const webDistDir = resolveWebDistDir();
  const currentVersion = resolveCurrentVersion();
  const sseClients = new Set<ServerResponse>();

  const broadcastEvent = (type: string, relPath?: string): void => {
    if (sseClients.size === 0) return;
    const payload = `data: ${JSON.stringify({ type, relPath, ts: Date.now() })}\n\n`;
    for (const client of sseClients) {
      try {
        client.write(payload);
      } catch {
        sseClients.delete(client);
      }
    }
  };

  const unsubscribeService = service.subscribe((ev) => {
    broadcastEvent(ev.type, ev.relPath);
  });

  const keepaliveTimer = setInterval(() => {
    for (const client of sseClients) {
      try {
        client.write(": keepalive\n\n");
      } catch {
        sseClients.delete(client);
      }
    }
  }, 20_000);
  keepaliveTimer.unref?.();

  const handler = async (
    req: IncomingMessage,
    res: ServerResponse
  ): Promise<void> => {
    const method = (req.method ?? "GET").toUpperCase();
    const parsedUrl = new URL(req.url ?? "/", `http://${host}:${options.port}`);
    const pathname = parsedUrl.pathname;

    if (pathname === "/api/mcp" || pathname === "/mcp") {
      await handleHivemarkMcpHttpRequest(service, req, res, undefined, {
        allowedHosts: [
          "127.0.0.1",
          "localhost",
          "hivemd.localhost",
          "[::1]",
          `127.0.0.1:${options.port}`,
          `localhost:${options.port}`,
          `hivemd.localhost:${options.port}`,
          `[::1]:${options.port}`,
        ],
      });
      return;
    }

    if (!pathname.startsWith("/api/")) {
      if (method !== "GET" && method !== "HEAD") {
        sendJson(res, 405, { error: "Method Not Allowed" });
        return;
      }
      await serveStaticFile(webDistDir, pathname, res);
      return;
    }

    try {
      const repo = service.getRepository();
      const workspace = service.getWorkspace();

      if (method === "GET" && pathname === "/api/events") {
        res.statusCode = 200;
        res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
        res.setHeader("Cache-Control", "no-cache, no-transform");
        res.setHeader("Connection", "keep-alive");
        res.setHeader("X-Accel-Buffering", "no");
        res.flushHeaders?.();
        res.write(`data: ${JSON.stringify({ type: "connected", ts: Date.now() })}\n\n`);
        sseClients.add(res);
        req.on("close", () => {
          sseClients.delete(res);
        });
        return;
      }

      if (method === "GET" && pathname === "/api/health") {
        sendJson(res, 200, {
          status: "ok",
          dialect: repo.dialect,
          authMode: "local",
          workspace: {
            id: workspace.id,
            slug: workspace.slug,
            name: workspace.name,
          },
          wsClients: sseClients.size,
        });
        return;
      }

      if (method === "GET" && pathname === "/api/auth/me") {
        sendJson(res, 200, {
          authMode: "local",
          authenticated: true,
          role: "admin",
          subject: "local-admin",
          displayName: "Local Admin",
        });
        return;
      }

      if (method === "GET" && pathname === "/api/system/version") {
        const info = await checkForUpdates({
          currentVersion,
          packageName: process.env.HIVEMARK_NPM_PACKAGE ?? "hivemd",
          githubRepo: process.env.HIVEMARK_UPDATE_REPO,
        });
        sendJson(res, 200, info);
        return;
      }

      if (method === "POST" && pathname === "/api/system/update") {
        const origin = req.headers.origin;
        if (origin) {
          try {
            const originHost = new URL(origin).hostname.toLowerCase();
            if (
              originHost !== "localhost" &&
              originHost !== "127.0.0.1" &&
              originHost !== "::1" &&
              !originHost.endsWith(".localhost")
            ) {
              sendJson(res, 403, { error: "Forbidden origin" });
              return;
            }
          } catch {
            sendJson(res, 403, { error: "Invalid origin" });
            return;
          }
        }

        const info = await checkForUpdates({
          currentVersion,
          packageName: process.env.HIVEMARK_NPM_PACKAGE ?? "hivemd",
          githubRepo: process.env.HIVEMARK_UPDATE_REPO,
          forceRefresh: true,
        });

        if (info.source === "offline") {
          sendJson(res, 503, {
            ok: false,
            error: "Unable to reach update registry (offline).",
          });
          return;
        }

        if (!info.updateAvailable) {
          sendJson(res, 200, {
            ok: true,
            updated: false,
            currentVersion: info.currentVersion,
            latestVersion: info.latestVersion,
            restarting: false,
          });
          return;
        }

        const isGitRepo = existsSync(path.join(repoRoot, ".git"));
        const installScript = path.join(repoRoot, "scripts", "install-global.mjs");
        if (isGitRepo && existsSync(installScript)) {
          for (const [cmd, args] of [
            ["git", ["pull", "--ff-only"]],
            ["pnpm", ["install"]],
            ["pnpm", ["build"]],
            ["node", [installScript, "--skip-web-build"]],
          ] as Array<[string, string[]]>) {
            const step = spawnSync(cmd, args, {
              cwd: repoRoot,
              encoding: "utf8",
              shell: process.platform === "win32",
            });
            if (step.status !== 0) {
              sendJson(res, 500, {
                ok: false,
                error:
                  step.stderr?.trim() ||
                  step.stdout?.trim() ||
                  `Update step failed: ${cmd} ${args.join(" ")}`,
              });
              return;
            }
          }
        } else {
          const pkgName = process.env.HIVEMARK_NPM_PACKAGE ?? "hivemd";
          const resNpm = spawnSync("npm", ["install", "-g", `${pkgName}@latest`], {
            encoding: "utf8",
            shell: process.platform === "win32",
          });
          if (resNpm.status !== 0) {
            sendJson(res, 500, {
              ok: false,
              error:
                resNpm.stderr?.trim() ||
                resNpm.stdout?.trim() ||
                "Failed to install latest hivemd package.",
            });
            return;
          }
        }

        clearUpdateCheckCache();
        sendJson(res, 200, {
          ok: true,
          updated: true,
          currentVersion: info.currentVersion,
          latestVersion: info.latestVersion,
          restarting: true,
        });

        // Gracefully respawn the updated CLI web server on the same port
        setTimeout(() => {
          server.close(() => {
            const entry = process.argv[1];
            if (entry) {
              const child = spawn(
                process.execPath,
                [
                  entry,
                  "run",
                  "web",
                  "--vault",
                  service.vaultPath,
                  "--repo",
                  repoRoot,
                  "--port",
                  String(boundPort),
                  "--host",
                  host,
                ],
                {
                  cwd: repoRoot,
                  detached: true,
                  stdio: "ignore",
                }
              );
              child.unref();
            }
            process.exit(0);
          });
        }, 250);
        return;
      }

      if (method === "GET" && pathname === "/api/tasks") {
        const statusParam = parsedUrl.searchParams.get("status");
        const complexityParam = parsedUrl.searchParams.get("complexity");
        const clusterParam = parsedUrl.searchParams.get("cluster");
        const assigneeParam = parsedUrl.searchParams.get("assignee");

        const tasks = await service.listTasks({
          status: statusParam ? TaskStatusSchema.parse(statusParam) : undefined,
          complexity: complexityParam
            ? TaskComplexitySchema.parse(complexityParam)
            : undefined,
          clusterSlug: clusterParam ? normalizeSlug(clusterParam) : undefined,
          assignee: assigneeParam || undefined,
        });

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
        sendJson(res, 200, { tasks, countsByStatus });
        return;
      }

      if (method === "POST" && pathname === "/api/tasks") {
        const body = CreateTaskBodySchema.parse(await readJsonBody(req));
        const result = await service.createTask(body);
        sendJson(res, 201, result);
        return;
      }

      if (method === "POST" && pathname === "/api/tasks/claim") {
        const body = ClaimTaskBodySchema.parse(await readJsonBody(req));
        const result = await service.claimNextTask({
          agentId: body.agentId,
          currentModel: body.currentModel,
          skills: body.skills,
          clusterSlug: body.cluster,
        });
        sendJson(res, 200, result);
        return;
      }

      const taskActionMatch = pathname.match(
        /^\/api\/tasks\/([^/]+)\/(handoff|complete|release-lock)$/
      );
      if (method === "POST" && taskActionMatch) {
        const taskId = decodeURIComponent(taskActionMatch[1]!);
        const action = taskActionMatch[2]!;
        const rawBody = await readJsonBody(req);
        if (action === "handoff") {
          const body = HandoffTaskBodySchema.parse(rawBody);
          const result = await service.handoffTask({
            taskId,
            agentId: body.agentId,
            nextComplexity: body.nextComplexity,
            notes: body.notes,
            targetStatus: body.targetStatus,
          });
          sendJson(res, 200, result);
          return;
        }
        if (action === "complete") {
          const body = CompleteTaskBodySchema.parse(rawBody);
          const result = await service.completeTask({
            taskId,
            agentId: body.agentId,
            resolvedModel: body.resolvedModel,
            evidence: body.evidence,
          });
          sendJson(res, 200, result);
          return;
        }
        const actorId =
          typeof (rawBody as { actorId?: unknown })?.actorId === "string"
            ? ((rawBody as { actorId: string }).actorId || "dashboard")
            : "dashboard";
        const task = await service.releaseTaskLock(taskId, actorId);
        sendJson(res, 200, { task });
        return;
      }

      const taskIdMatch = pathname.match(/^\/api\/tasks\/([^/]+)$/);
      if (taskIdMatch) {
        const taskId = decodeURIComponent(taskIdMatch[1]!);
        if (method === "GET") {
          const task = await repo.getTask(workspace.id, taskId);
          if (!task) {
            sendJson(res, 404, {
              error: `Task not found: ${taskId.toUpperCase()}`,
            });
            return;
          }
          const dependencies = await repo.getTaskDependencies(
            workspace.id,
            task.id
          );
          const node = await repo.getNodeBySlug(
            workspace.id,
            task.id.toLowerCase()
          );
          const relPath = node?.relPath ?? `tasks/${task.id}.md`;
          let markdown: string | null = null;
          let frontmatter: Record<string, unknown> = node?.frontmatter ?? {};
          try {
            const absPath = await assertWithinVault(service.vaultPath, relPath);
            markdown = await readFile(absPath, "utf8");
            frontmatter = parseTaskDocument(markdown, relPath).frontmatter;
          } catch {
            markdown = null;
          }
          sendJson(res, 200, {
            task,
            dependencies,
            relPath,
            markdown,
            frontmatter,
          });
          return;
        }
        if (method === "DELETE") {
          const result = await service.deleteTask(taskId, "dashboard");
          sendJson(res, 200, { deleted: true, ...result });
          return;
        }
      }

      if (method === "GET" && pathname === "/api/graph") {
        const [nodes, edges, tasks] = await Promise.all([
          repo.listNodes(workspace.id),
          repo.listEdges(workspace.id),
          repo.listTasks(workspace.id),
        ]);
        const clusters = nodes.filter((n) => n.nodeType === "cluster");
        sendJson(res, 200, { nodes, edges, clusters, tasks });
        return;
      }

      const subgraphMatch = pathname.match(/^\/api\/graph\/subgraph\/([^/]+)$/);
      if (method === "GET" && subgraphMatch) {
        const taskId = decodeURIComponent(subgraphMatch[1]!);
        const depth = parsedUrl.searchParams.get("depth") === "2" ? 2 : 1;
        const result = await service.getGraphContext({ taskId, depth });
        sendJson(res, 200, result);
        return;
      }

      const nodeMatch = pathname.match(/^\/api\/nodes\/([^/]+)$/);
      if (method === "GET" && nodeMatch) {
        const slug = decodeURIComponent(nodeMatch[1]!);
        const node = await repo.getNodeBySlug(
          workspace.id,
          normalizeSlug(slug)
        );
        if (!node) {
          sendJson(res, 404, { error: `Node not found: ${slug}` });
          return;
        }
        if (node.nodeType === "phantom") {
          sendJson(res, 200, { node, content: null });
          return;
        }
        const absPath = await assertWithinVault(
          service.vaultPath,
          node.relPath
        );
        const content = await readFile(absPath, "utf8");
        sendJson(res, 200, { node, content });
        return;
      }

      if (method === "GET" && pathname === "/api/models") {
        const models = await repo.listModelCatalog();
        sendJson(res, 200, {
          models,
          tiers: {
            low: models.filter((m) => m.tier === "low"),
            medium: models.filter((m) => m.tier === "medium"),
            high: models.filter((m) => m.tier === "high"),
          },
        });
        return;
      }

      if (method === "POST" && pathname === "/api/models/sync") {
        const cfg = service.getConfig();
        const thresholds = {
          lowMaxInputPerM: cfg.model_tiers.low_max_input_per_m,
          mediumMaxInputPerM: cfg.model_tiers.medium_max_input_per_m,
        };
        const synced = await syncModelCatalog({
          vaultRoot: service.vaultPath,
          thresholds,
          forceRefresh: true,
        }).catch(() => ({
          source: "bundled" as const,
          models: BUNDLED_MODEL_CATALOG.map((m) => ({
            ...m,
            tier: classifyModelTier(m.inputPricePerM, thresholds),
          })),
        }));
        await repo.upsertModelCatalog(synced.models);
        sendJson(res, 200, {
          source: synced.source,
          count: synced.models.length,
          models: synced.models,
        });
        return;
      }

      if (method === "GET" && pathname === "/api/logs") {
        const taskId = parsedUrl.searchParams.get("taskId") || undefined;
        const agentId = parsedUrl.searchParams.get("agentId") || undefined;
        const limitRaw = parsedUrl.searchParams.get("limit");
        const parsedLimit = limitRaw ? Number.parseInt(limitRaw, 10) : 100;
        const logs = await repo.listLogs(workspace.id, {
          taskId,
          agentId,
          limit: Number.isFinite(parsedLimit) ? parsedLimit : 100,
        });
        sendJson(res, 200, { logs });
        return;
      }

      if (method === "GET" && pathname === "/api/vault/tree") {
        const tree = await service.listVaultTree();
        sendJson(res, 200, {
          vaultName: workspace.name,
          storage: "local",
          tree,
        });
        return;
      }

      if (pathname === "/api/vault/file") {
        if (method === "GET") {
          const relPath = parsedUrl.searchParams.get("path");
          if (!relPath) {
            sendJson(res, 400, { error: "Missing query parameter: path" });
            return;
          }
          const file = await service.readVaultFile(relPath);
          sendJson(res, 200, file);
          return;
        }
        if (method === "PUT") {
          const body = WriteVaultFileBodySchema.parse(await readJsonBody(req));
          const result = await service.writeVaultFile(
            body.relPath,
            body.content
          );
          sendJson(res, 200, result);
          return;
        }
        if (method === "POST") {
          const body = WriteVaultFileBodySchema.parse(await readJsonBody(req));
          const normalized = body.relPath
            .replace(/\\/g, "/")
            .replace(/^\/+/, "")
            .trim();
          const absPath = await assertWithinVault(
            service.vaultPath,
            normalized
          );
          let exists = false;
          try {
            await access(absPath);
            exists = true;
          } catch {
            exists = false;
          }
          if (exists) {
            sendJson(res, 409, {
              error: `Vault file already exists: ${normalized}`,
            });
            return;
          }
          const result = await service.writeVaultFile(normalized, body.content);
          sendJson(res, 201, result);
          return;
        }
        if (method === "DELETE") {
          const relPath = parsedUrl.searchParams.get("path");
          if (!relPath) {
            sendJson(res, 400, { error: "Missing query parameter: path" });
            return;
          }
          const result = await service.deleteVaultFile(relPath);
          sendJson(res, 200, { deleted: true, relPath: result.relPath });
          return;
        }
      }

      if (method === "POST" && pathname === "/api/vault/folder") {
        const body = CreateVaultFolderBodySchema.parse(await readJsonBody(req));
        const result = await service.createVaultFolder(body.relPath);
        sendJson(res, 201, result);
        return;
      }

      if (method === "GET" && pathname === "/api/vault/search") {
        const q = parsedUrl.searchParams.get("q") ?? "";
        const results = await service.searchVaultContent(q);
        sendJson(res, 200, { query: q, results });
        return;
      }

      if (method === "POST" && pathname === "/api/vault/rename") {
        const body = RenameVaultFileBodySchema.parse(await readJsonBody(req));
        const result = await service.renameVaultFile(
          body.fromRelPath,
          body.toRelPath
        );
        sendJson(res, 200, result);
        return;
      }

      if (pathname === "/api/vault/asset") {
        if (method === "POST") {
          const body = UploadVaultAssetBodySchema.parse(
            await readJsonBody(req)
          );
          const result = await service.saveVaultAsset(body);
          sendJson(res, 201, result);
          return;
        }
        if (method === "GET") {
          const relPath = parsedUrl.searchParams.get("path");
          if (!relPath) {
            sendJson(res, 400, { error: "Missing query parameter: path" });
            return;
          }
          const { buffer, mimeType } = await service.readVaultAsset(relPath);
          res.statusCode = 200;
          res.setHeader("Content-Type", mimeType);
          res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
          res.setHeader("X-Content-Type-Options", "nosniff");
          res.setHeader("Cache-Control", "public, max-age=3600");
          res.end(buffer);
          return;
        }
      }

      if (method === "GET" && pathname === "/api/mcp/ides") {
        const ides = await detectInstalledIdes({ projectRoot: repoRoot });
        sendJson(res, 200, { ides, vaultPath: service.vaultPath });
        return;
      }

      if (method === "POST" && pathname === "/api/mcp/connect") {
        const body = ConnectIdesBodySchema.parse(await readJsonBody(req));
        const results = await connectIdes({
          targets: body.targets as IdeTargetId[] | undefined,
          scope: body.scope ?? "global",
          vaultPath: service.vaultPath,
          remoteUrl: body.remoteUrl,
          token: body.token,
          remove: body.remove,
          projectRoot: repoRoot,
        });
        sendJson(res, 200, { results });
        return;
      }

      sendJson(res, 404, { error: `Not Found: ${method} ${pathname}` });
    } catch (error) {
      const err = error as NodeJS.ErrnoException & { issues?: unknown };
      if (err.code === "ENOENT") {
        sendJson(res, 404, { error: err.message });
        return;
      }
      if (err.code === "EEXIST") {
        sendJson(res, 409, { error: err.message });
        return;
      }
      if (err.name === "ZodError") {
        sendJson(res, 400, { error: "Validation failed", issues: err.issues });
        return;
      }
      sendJson(res, 500, { error: err.message || "Internal Server Error" });
    }
  };

  const server = createServer((req, res) => {
    void handler(req, res).catch((err) => {
      console.error("[hivemd-web] unhandled error:", err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: "Internal Server Error" });
      }
    });
  });

  server.on("close", () => {
    clearInterval(keepaliveTimer);
    unsubscribeService();
    for (const client of sseClients) {
      try {
        client.end();
      } catch {
        // Ignore close errors
      }
    }
    sseClients.clear();
  });

  const boundPort = await new Promise<number>((resolve, reject) => {
    const tryListen = (candidatePort: number, remainingAttempts: number) => {
      server.once("error", (err: NodeJS.ErrnoException) => {
        if (err.code === "EADDRINUSE" && remainingAttempts > 0) {
          tryListen(candidatePort + 1, remainingAttempts - 1);
          return;
        }
        reject(err);
      });
      server.listen(candidatePort, host, () => {
        const addr = server.address();
        const actualPort =
          addr && typeof addr === "object" ? addr.port : candidatePort;
        resolve(actualPort);
      });
    };
    tryListen(options.port, 10);
  });

  return { server, port: boundPort, webDistDir };
}
