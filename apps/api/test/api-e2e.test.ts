import "reflect-metadata";
import { execFile } from "node:child_process";
import { cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { io as createSocketClient, type Socket } from "socket.io-client";
import request from "supertest";
import { afterEach, describe, expect, it } from "vitest";
import { ApiConfigSchema, createHivemarkApiApp } from "../src/index.js";
import { HivemarkRuntime } from "../src/hivemark/hivemark.provider.js";

const execFileAsync = promisify(execFile);
const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function setupVaultAndGitRepo(): Promise<{
  vaultDir: string;
  repoDir: string;
  commitSha: string;
}> {
  const vaultDir = await makeTempDir("hm-api-vault-");
  const repoDir = await makeTempDir("hm-api-repo-");

  const monorepoRoot = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../.."
  );
  await cp(path.join(monorepoRoot, "templates", "sample-vault"), vaultDir, {
    recursive: true,
  });

  const gitEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: "Hivemark API Test",
    GIT_AUTHOR_EMAIL: "api@hivemark.local",
    GIT_COMMITTER_NAME: "Hivemark API Test",
    GIT_COMMITTER_EMAIL: "api@hivemark.local",
  };
  await execFileAsync("git", ["init"], { cwd: repoDir, env: gitEnv });
  await writeFile(path.join(repoDir, "app.ts"), "export const ok = true;\n", "utf8");
  await execFileAsync("git", ["add", "app.ts"], { cwd: repoDir, env: gitEnv });
  await execFileAsync("git", ["commit", "-m", "feat: initial api test commit"], {
    cwd: repoDir,
    env: gitEnv,
  });
  const { stdout } = await execFileAsync("git", ["rev-parse", "HEAD"], {
    cwd: repoDir,
    env: gitEnv,
  });

  return { vaultDir, repoDir, commitSha: stdout.trim() };
}

function connectWs(baseUrl: string, token?: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = createSocketClient(`${baseUrl}/events`, {
      transports: ["websocket"],
      ...(token ? { auth: { token } } : {}),
    });
    const timer = setTimeout(() => {
      socket.disconnect();
      reject(new Error("WebSocket connection timed out"));
    }, 5000);
    socket.once("connect", () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.once("connect_error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((d) => rm(d, { recursive: true, force: true }))
  );
});

describe("NestJS API + WebSockets + Auth E2E", () => {
  it("serves REST endpoints, enforces Evidence Gate, and broadcasts WebSocket events in local mode", async () => {
    const { vaultDir, repoDir, commitSha } = await setupVaultAndGitRepo();

    const config = ApiConfigSchema.parse({
      port: 0,
      host: "127.0.0.1",
      vaultPath: vaultDir,
      repoRoot: repoDir,
      authMode: "local",
      watchVault: false,
      skipRemoteModelSync: true,
    });

    const app = await createHivemarkApiApp(config);
    await app.listen(0, "127.0.0.1");
    const serverUrl = await app.getUrl();
    const httpServer = app.getHttpServer();

    const receivedEvents: Array<{ type: string; taskId?: string }> = [];
    const socket = await connectWs(serverUrl);
    socket.on("hivemark:event", (ev: { type: string; taskId?: string }) => {
      receivedEvents.push(ev);
    });

    try {
      const health = await request(httpServer).get("/api/health").expect(200);
      expect(health.body.status).toBe("ok");
      expect(health.body.dialect).toBe("sqlite");
      expect(health.body.authMode).toBe("local");

      const listRes = await request(httpServer).get("/api/tasks").expect(200);
      expect(listRes.body.tasks.length).toBeGreaterThanOrEqual(3);

      // Create TASK-044 depending on TASK-042
      const createRes = await request(httpServer)
        .post("/api/tasks")
        .send({
          title: "Add NestJS smoke check",
          objective: "Verify API task creation and WS broadcast",
          complexity: "low",
          cluster: "module-auth",
          dependsOn: ["TASK-042"],
        })
        .expect(201);
      expect(createRes.body.task.id).toBe("TASK-044");
      expect(createRes.body.task.status).toBe("backlog");

      // Claim TASK-042
      const claimRes = await request(httpServer)
        .post("/api/tasks/claim")
        .send({
          agentId: "antigravity",
          currentModel: "google/gemini-2.5-flash",
        })
        .expect(200);
      expect(claimRes.body.claimed).toBe(true);
      expect(claimRes.body.task.id).toBe("TASK-042");

      const checkpoint = await app.get(HivemarkRuntime).service.reportProgress({ task_id: "TASK-042", agent_id: "antigravity", claimed_at: claimRes.body.task.claimedAt, stage: "testing", summary: "Prepared handoff", next_step: "Run checks" });
      const remoteCheck = await request(httpServer).post(`/api/tasks/TASK-042/checkpoints/${checkpoint.id}/remote`).expect(200);
      expect(remoteCheck.body).toMatchObject({ status: "checkpoint_incomplete", checkedAt: expect.any(String), checkedBy: expect.any(String) });
      const savedHandoff = await request(httpServer).get("/api/tasks/TASK-042").expect(200);
      expect(savedHandoff.body.checkpoints).toEqual(expect.arrayContaining([expect.objectContaining({ id: checkpoint.id, remoteVerification: remoteCheck.body })]));

      // Attempt complete with placeholder test summary -> 422 EvidenceGateError
      const badComplete = await request(httpServer)
        .post("/api/tasks/TASK-042/complete")
        .send({
          agentId: "antigravity",
          evidence: {
            git_commit: { commitSha },
            test_output: {
              command: "pnpm test",
              exitCode: 0,
              summary: "ok",
            },
          },
        })
        .expect(422);
      expect(badComplete.body.error).toBe("EvidenceGateError");

      // Complete with valid evidence -> 200 & unlocks TASK-043 + TASK-044
      const okComplete = await request(httpServer)
        .post("/api/tasks/TASK-042/complete")
        .send({
          agentId: "antigravity",
          evidence: {
            git_commit: { commitSha },
            test_output: {
              command: "pnpm test",
              exitCode: 0,
              summary: "18 passed (18)",
              passedCount: 18,
            },
          },
        })
        .expect(200);
      expect(okComplete.body.task.status).toBe("done");
      expect(okComplete.body.unlockedTaskIds.sort()).toEqual([
        "TASK-043",
        "TASK-044",
      ]);

      // Graph, node, models, and logs endpoints
      const graphRes = await request(httpServer).get("/api/graph").expect(200);
      expect(graphRes.body.nodes.length).toBeGreaterThanOrEqual(6);
      expect(graphRes.body.edges.length).toBeGreaterThan(0);

      const subRes = await request(httpServer)
        .get("/api/graph/subgraph/TASK-042?depth=1")
        .expect(200);
      expect(subRes.body.documents.length).toBeGreaterThanOrEqual(3);

      const nodeRes = await request(httpServer)
        .get("/api/nodes/auth-schema")
        .expect(200);
      expect(nodeRes.body.content).toContain("auth.invalid_credentials");

      const modelsRes = await request(httpServer).get("/api/models").expect(200);
      expect(modelsRes.body.tiers.low.length).toBeGreaterThan(0);

      const logsRes = await request(httpServer)
        .get("/api/logs?taskId=TASK-042")
        .expect(200);
      expect(logsRes.body.logs.length).toBeGreaterThan(0);

      // Built-in Vault CRUD + path-traversal security checks
      const treeRes = await request(httpServer).get("/api/vault/tree").expect(200);
      expect(treeRes.body.tree.length).toBeGreaterThan(0);

      await request(httpServer)
        .post("/api/vault/file")
        .send({
          relPath: "knowledge/new-spec.md",
          content: "# New Spec\nLinked to [[auth-schema]].\n",
        })
        .expect(201);

      const readNew = await request(httpServer)
        .get("/api/vault/file?path=knowledge/new-spec.md")
        .expect(200);
      expect(readNew.body.content).toContain("# New Spec");

      await request(httpServer)
        .put("/api/vault/file")
        .send({
          relPath: "knowledge/new-spec.md",
          content: "# New Spec v2\nUpdated.\n",
        })
        .expect(200);

      // Full-text content search
      const searchRes = await request(httpServer)
        .get("/api/vault/search?q=auth.invalid_credentials")
        .expect(200);
      expect(searchRes.body.results.length).toBeGreaterThanOrEqual(1);
      expect(searchRes.body.results[0].relPath).toBe("knowledge/auth-schema.md");

      // Rename note and verify [[wikilinks]] auto-update in referencing notes
      await request(httpServer)
        .post("/api/vault/file")
        .send({
          relPath: "knowledge/ref-check.md",
          content: "See [[new-spec]] for details.\n",
        })
        .expect(201);

      const renameRes = await request(httpServer)
        .post("/api/vault/rename")
        .send({
          fromRelPath: "knowledge/new-spec.md",
          toRelPath: "knowledge/renamed-spec.md",
        })
        .expect(200);
      expect(renameRes.body.updatedFiles).toContain("knowledge/ref-check.md");

      const refAfterRename = await request(httpServer)
        .get("/api/vault/file?path=knowledge/ref-check.md")
        .expect(200);
      expect(refAfterRename.body.content).toContain("[[renamed-spec]]");

      // Image asset upload & retrieval (and SVG rejection)
      const tinyPngBase64 =
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
      const assetUpload = await request(httpServer)
        .post("/api/vault/asset")
        .send({
          filename: "pixel.png",
          mimeType: "image/png",
          dataBase64: tinyPngBase64,
        })
        .expect(201);
      expect(assetUpload.body.relPath).toMatch(/^assets\/.*-pixel\.png$/);

      const assetGet = await request(httpServer)
        .get(assetUpload.body.url)
        .expect(200);
      expect(assetGet.headers["content-type"]).toContain("image/png");

      await request(httpServer)
        .post("/api/vault/asset")
        .send({
          filename: "xss.svg",
          mimeType: "image/svg+xml",
          dataBase64: Buffer.from("<svg/>").toString("base64"),
        })
        .expect(400);

      await request(httpServer)
        .delete("/api/vault/file?path=knowledge/renamed-spec.md")
        .expect(200);

      await request(httpServer)
        .delete("/api/vault/file?path=knowledge/ref-check.md")
        .expect(200);

      await request(httpServer)
        .get("/api/vault/file?path=../../etc/passwd")
        .expect(400);

      await request(httpServer)
        .put("/api/vault/file")
        .send({ relPath: ".hivemark/config.yaml", content: "hacked: true" })
        .expect(400);

      // Remote Streamable HTTP MCP endpoint (/api/mcp)
      const mcpInitRes = await request(httpServer)
        .post("/api/mcp")
        .set("Accept", "application/json, text/event-stream")
        .send({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {
            protocolVersion: "2025-03-26",
            capabilities: {},
            clientInfo: { name: "api-e2e", version: "0.1.0" },
          },
        })
        .expect(200);
      expect(mcpInitRes.text).toContain("hivemd");

      // Give WS event loop a brief tick to flush
      await new Promise((r) => setTimeout(r, 50));
      const eventTypes = receivedEvents.map((e) => e.type);
      expect(eventTypes).toContain("task.created");
      expect(eventTypes).toContain("task.claimed");
      expect(eventTypes).toContain("task.completed");
      expect(eventTypes).toContain("task.unlocked");

      // CSWSH protection: disallow untrusted browser Origin header
      await new Promise<void>((resolve) => {
        const evilSocket = createSocketClient(`${serverUrl}/events`, {
          transports: ["websocket"],
          extraHeaders: { Origin: "https://evil.example" },
          reconnection: false,
        });
        const timer = setTimeout(() => {
          evilSocket.disconnect();
          resolve();
        }, 1500);
        evilSocket.once("disconnect", () => {
          clearTimeout(timer);
          expect(evilSocket.connected).toBe(false);
          resolve();
        });
        evilSocket.once("connect_error", () => {
          clearTimeout(timer);
          resolve();
        });
      });
    } finally {
      socket.disconnect();
      await app.close();
    }
  });

  it("enforces Bearer auth on protected REST and WebSocket endpoints in clerk mode", async () => {
    const { vaultDir, repoDir } = await setupVaultAndGitRepo();

    const config = ApiConfigSchema.parse({
      port: 0,
      host: "127.0.0.1",
      vaultPath: vaultDir,
      repoRoot: repoDir,
      authMode: "clerk",
      clerkSecretKey: "sk_test_dummy_key",
      agentApiToken: "hm_test_secret_token",
      watchVault: false,
      skipRemoteModelSync: true,
    });

    const app = await createHivemarkApiApp(config);
    await app.listen(0, "127.0.0.1");
    const httpServer = app.getHttpServer();

    try {
      await request(httpServer).get("/api/health").expect(200);
      await request(httpServer).get("/api/tasks").expect(401);
      await request(httpServer)
        .get("/api/tasks")
        .set("Authorization", "Bearer wrong_token")
        .expect(401);

      const okRes = await request(httpServer)
        .get("/api/tasks")
        .set("Authorization", "Bearer hm_test_secret_token")
        .expect(200);
      expect(okRes.body.tasks.length).toBeGreaterThanOrEqual(3);

      // /api/mcp also enforces Bearer auth in clerk mode
      await request(httpServer)
        .post("/api/mcp")
        .set("Accept", "application/json, text/event-stream")
        .send({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} })
        .expect(401);

      await request(httpServer)
        .post("/api/mcp")
        .set("Authorization", "Bearer hm_test_secret_token")
        .set("Accept", "application/json, text/event-stream")
        .send({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {
            protocolVersion: "2025-03-26",
            capabilities: {},
            clientInfo: { name: "clerk-mcp", version: "0.1.0" },
          },
        })
        .expect(200);
    } finally {
      await app.close();
    }
  });
});
