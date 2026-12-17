import { mkdtemp, rm } from "node:fs/promises";
import { createServer, request as httpRequest, type Server } from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { HivemarkService, handleHivemarkMcpHttpRequest } from "../src/index.js";
import { startLocalWebServer } from "../src/web-server.js";

describe("MCP HTTP Security Guards", () => {
  let tempDir = "";
  let server: Server | null = null;
  let service: HivemarkService | null = null;

  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
      server = null;
    }
    if (service) {
      await service.close();
      service = null;
    }
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true });
      tempDir = "";
    }
  });

  it("blocks DNS-rebinding Host, invalid Origin, missing Bearer token, and >1MB payloads", async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), "hivemd-http-sec-"));
    service = new HivemarkService({
      vaultPath: tempDir,
      skipRemoteModelSync: true,
    });
    await service.initialize();

    server = createServer((req, res) => {
      void handleHivemarkMcpHttpRequest(service!, req, res, undefined, {
        allowedHosts: ["127.0.0.1", "localhost"],
        allowedOrigins: ["http://localhost:5173"],
        expectedBearerToken: "test-mcp-bearer-token-32-chars-min",
      });
    });

    await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
    const addr = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}/mcp`;

    // 1. Disallowed Host header (DNS rebinding) -> 403 (via raw node:http so Host is not stripped)
    const rebindStatus = await new Promise<number>((resolve, reject) => {
      const req = httpRequest(
        {
          hostname: "127.0.0.1",
          port: addr.port,
          path: "/mcp",
          method: "POST",
          headers: {
            Host: "evil.example.com",
            "Content-Type": "application/json",
            "Content-Length": "2",
          },
        },
        (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        }
      );
      req.on("error", reject);
      req.end("{}");
    });
    expect(rebindStatus).toBe(403);

    // 2. Disallowed Origin -> 403
    const originRes = await fetch(baseUrl, {
      method: "POST",
      headers: {
        Origin: "https://attacker.example",
        "Content-Type": "application/json",
      },
      body: "{}",
    });
    expect(originRes.status).toBe(403);

    // 3. Missing / invalid Bearer token -> 401
    const unauthRes = await fetch(baseUrl, {
      method: "POST",
      headers: {
        Authorization: "Bearer wrong-token",
        "Content-Type": "application/json",
      },
      body: "{}",
    });
    expect(unauthRes.status).toBe(401);

    // 4. Oversized payload (> 1 MB) -> 413
    const hugeBody = JSON.stringify({ data: "x".repeat(1024 * 1024 + 500) });
    const hugeRes = await fetch(baseUrl, {
      method: "POST",
      headers: {
        Authorization: "Bearer test-mcp-bearer-token-32-chars-min",
        "Content-Type": "application/json",
      },
      body: hugeBody,
    });
    expect(hugeRes.status).toBe(413);

    // 5. Valid loopback + Bearer + MCP initialize -> 200
    const okRes = await fetch(baseUrl, {
      method: "POST",
      headers: {
        Authorization: "Bearer test-mcp-bearer-token-32-chars-min",
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2024-11-05",
          capabilities: {},
          clientInfo: { name: "vitest", version: "1.0.0" },
        },
      }),
    });
    expect(okRes.status).toBe(200);
  });

  it("blocks cross-origin CSRF and text/plain simple requests on local web server", async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), "hm-web-csrf-"));
    service = new HivemarkService({ vaultPath: tempDir });
    await service.initialize();

    const started = await startLocalWebServer({
      service,
      host: "127.0.0.1",
      port: 0,
      repoRoot: tempDir,
    });
    server = started.server;

    const baseUrl = `http://127.0.0.1:${started.port}`;

    // Cross-origin POST -> 403
    const csrfRes = await fetch(`${baseUrl}/api/mcp/connect`, {
      method: "POST",
      headers: {
        Origin: "https://evil.example.com",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ targets: ["codex"] }),
    });
    expect(csrfRes.status).toBe(403);

    // Non-JSON Content-Type (simple request) -> 415
    const plainRes = await fetch(`${baseUrl}/api/tasks`, {
      method: "POST",
      headers: {
        "Content-Type": "text/plain",
      },
      body: JSON.stringify({ title: "x", objective: "y" }),
    });
    expect(plainRes.status).toBe(415);
  });
});
