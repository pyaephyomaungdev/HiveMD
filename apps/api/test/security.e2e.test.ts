import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { INestApplication } from "@nestjs/common";
import { afterEach, describe, expect, it } from "vitest";
import { loadApiConfigFromEnv } from "../src/config.js";
import { createHivemarkApiApp } from "../src/create-app.js";

const VALID_1X1_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

describe("HiveMD API Security & RBAC E2E", () => {
  let app: INestApplication | null = null;
  let tempVault = "";

  afterEach(async () => {
    if (app) {
      await app.close();
      app = null;
    }
    if (tempVault) {
      await rm(tempVault, { recursive: true, force: true });
      tempVault = "";
    }
  });

  it("fails closed when non-loopback host or remote DB uses AUTH_MODE=local", () => {
    expect(() =>
      loadApiConfigFromEnv({
        HIVEMARK_API_HOST: "0.0.0.0",
        AUTH_MODE: "local",
      })
    ).toThrow(/Security policy violation/);

    expect(() =>
      loadApiConfigFromEnv({
        DATABASE_URL: "d1://0123456789abcdef0123456789abcdef:tok@fedcba9876543210fedcba9876543210",
        AUTH_MODE: "local",
      })
    ).toThrow(/Security policy violation/);
  });

  it("enforces token RBAC, CSRF cookies, asset magic-bytes, path guards, and rate limiting", async () => {
    tempVault = await mkdtemp(path.join(os.tmpdir(), "hivemd-api-sec-"));
    await mkdir(path.join(tempVault, "tasks"), { recursive: true });
    await mkdir(path.join(tempVault, "knowledge"), { recursive: true });
    await writeFile(
      path.join(tempVault, "tasks", "TASK-001.md"),
      [
        "---",
        "id: TASK-001",
        "title: Sample",
        "type: task",
        "status: ready",
        "complexity: low",
        "---",
        "# TASK-001",
      ].join("\n"),
      "utf8"
    );

    const adminToken = "hmd_admin_test_super_secret_token_32chars_minimum";
    const config = loadApiConfigFromEnv({
      HIVEMARK_VAULT_PATH: tempVault,
      HIVEMARK_API_HOST: "127.0.0.1",
      HIVEMARK_API_PORT: "0",
      AUTH_MODE: "token",
      HIVEMARK_ADMIN_TOKEN: adminToken,
      HIVEMARK_CORS_ORIGINS: "http://localhost:5173",
      HIVEMARK_WATCH_VAULT: "false",
      HIVEMARK_SKIP_REMOTE_MODEL_SYNC: "true",
    });

    app = await createHivemarkApiApp(config);
    await app.listen(0, "127.0.0.1");
    const url = await app.getUrl();

    // 1. Unauthenticated /api/tasks -> 401; /api/health omits workspace id
    const healthAnon = await fetch(`${url}/api/health`).then((r) => r.json());
    expect(healthAnon.workspace).toBeUndefined();
    expect((await fetch(`${url}/api/tasks`)).status).toBe(401);

    // 2. Admin creates agent & viewer tokens
    const mintAgentRes = await fetch(`${url}/api/auth/tokens`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${adminToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ name: "ci-agent", role: "agent" }),
    });
    expect(mintAgentRes.status).toBe(201);
    const { rawToken: agentToken, token: agentMeta } =
      (await mintAgentRes.json()) as {
        rawToken: string;
        token: { id: string };
      };

    const mintViewerRes = await fetch(`${url}/api/auth/tokens`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${adminToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ name: "auditor", role: "viewer" }),
    });
    const { rawToken: viewerToken } = (await mintViewerRes.json()) as {
      rawToken: string;
    };

    // 3. RBAC: viewer blocked from POST /api/tasks (403); agent blocked from tasks/*.md overwrite & DELETE
    expect(
      (
        await fetch(`${url}/api/tasks`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${viewerToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ title: "x", objective: "y" }),
        })
      ).status
    ).toBe(403);

    expect(
      (
        await fetch(`${url}/api/vault/file`, {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${agentToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            relPath: "tasks/TASK-001.md",
            content: "# hacked",
          }),
        })
      ).status
    ).toBe(403);

    // Path-obfuscated variants must be blocked for agents too
    for (const relPath of [
      "./tasks/TASK-NEW.md",
      "knowledge/../tasks/TASK-NEW.md",
      "Tasks//TASK-NEW.md",
      "tasks/./TASK-NEW.md",
    ]) {
      for (const method of ["PUT", "POST"] as const) {
        const res = await fetch(`${url}/api/vault/file`, {
          method,
          headers: {
            Authorization: `Bearer ${agentToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ relPath, content: "# hacked" }),
        });
        expect([method, relPath, [400, 403].includes(res.status)]).toEqual([method, relPath, true]);
      }
    }

    expect(
      (
        await fetch(`${url}/api/vault/file?path=tasks/TASK-001.md`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${agentToken}` },
        })
      ).status
    ).toBe(403);

    // 4. Vault tree must not leak host OS vaultPath; nested dot folder blocked
    const tree = await fetch(`${url}/api/vault/tree`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    }).then((r) => r.json());
    expect(tree.vaultPath).toBeUndefined();

    expect(
      (
        await fetch(`${url}/api/vault/folder`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${adminToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ relPath: "knowledge/.hivemark" }),
        })
      ).status
    ).toBe(400);

    // 5. Image polyglot rejected (400), valid PNG accepted + sandboxed CSP headers
    expect(
      (
        await fetch(`${url}/api/vault/asset`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${adminToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            filename: "evil.png",
            mimeType: "image/png",
            dataBase64: Buffer.from("<html><script>alert(1)</script></html>").toString(
              "base64"
            ),
          }),
        })
      ).status
    ).toBe(400);

    const goodAssetRes = await fetch(`${url}/api/vault/asset`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${adminToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        filename: "ok.png",
        mimeType: "image/png",
        dataBase64: VALID_1X1_PNG_BASE64,
      }),
    });
    expect(goodAssetRes.status).toBe(201);
    const { url: assetPath } = (await goodAssetRes.json()) as { url: string };
    const assetDownload = await fetch(`${url}${assetPath}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(assetDownload.headers.get("content-security-policy")).toContain(
      "sandbox"
    );
    expect(assetDownload.headers.get("x-content-type-options")).toBe("nosniff");

    // 6. Cookie session + CSRF Origin check
    const loginRes = await fetch(`${url}/api/auth/session`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: adminToken }),
    });
    expect(loginRes.status).toBe(200);
    const setCookie = loginRes.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Strict");
    const cookiePair = setCookie.split(";")[0]!;

    const csrfBlocked = await fetch(`${url}/api/vault/folder`, {
      method: "POST",
      headers: {
        Cookie: cookiePair,
        Origin: "https://evil.example",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ relPath: "notes" }),
    });
    expect(csrfBlocked.status).toBe(403);

    // 7. Token revocation immediately invalidates token
    expect(
      (
        await fetch(`${url}/api/auth/tokens/${agentMeta.id}`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${adminToken}` },
        })
      ).status
    ).toBe(200);
    expect(
      (
        await fetch(`${url}/api/tasks`, {
          headers: { Authorization: `Bearer ${agentToken}` },
        })
      ).status
    ).toBe(401);

    // 8. Brute-force 401 rate limit -> 429
    let saw429 = false;
    for (let i = 0; i < 12; i += 1) {
      const r = await fetch(`${url}/api/tasks`, {
        headers: { Authorization: "Bearer bad-token" },
      });
      if (r.status === 429) {
        saw429 = true;
        break;
      }
    }
    expect(saw429).toBe(true);
  });
});
