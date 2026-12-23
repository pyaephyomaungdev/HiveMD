#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { applyLegacyProcessEnv, checkForUpdates } from "@hivemd/core";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { resolveHivemdSourceCheckout } from "./install-root.js";
import { handleHivemdMcpHttpRequest } from "./http.js";
import { connectIdes, type IdeTargetId } from "./ide-connect.js";
import {
  initializeVaultDirectory,
  runInteractiveInitWizard,
} from "./init-wizard.js";
import { createHivemdMcpServer } from "./mcp.js";
import { HivemdService } from "./service.js";
import { resolveCurrentVersion } from "./version.js";
import { startLocalWebServer } from "./web-server.js";

type CliCommand =
  | "mcp"
  | "init"
  | "setup"
  | "print-mcp"
  | "connect"
  | "disconnect"
  | "open"
  | "web"
  | "update"
  | "version";

function isLoopbackHost(host: string): boolean {
  const normalized = host.trim().toLowerCase();
  return (
    normalized === "127.0.0.1" ||
    normalized === "localhost" ||
    normalized === "::1" ||
    normalized === "[::1]" ||
    normalized.endsWith(".localhost")
  );
}

function parseCliArgs(argv: string[]): {
  command: CliCommand;
  vaultPath: string;
  repoRoot: string;
  agentId: string;
  watch: boolean;
  http: boolean;
  port: number;
  host: string;
  remoteUrl?: string;
  token?: string;
  ides?: IdeTargetId[];
  scope: "global" | "project" | "both";
  dryRun: boolean;
  nonInteractive: boolean;
} {
  let command: CliCommand =
    argv.length === 0 && process.stdin.isTTY && process.stdout.isTTY
      ? "init"
      : "mcp";
  let startIdx = 0;
  if (argv[0] === "--version" || argv[0] === "-v" || argv[0] === "version") {
    command = "version";
    startIdx = 1;
  } else if (argv[0] === "run") {
    if (
      argv[1] === "web" ||
      argv[1] === "open" ||
      argv[1] === "mcp" ||
      argv[1] === "init" ||
      argv[1] === "setup" ||
      argv[1] === "connect" ||
      argv[1] === "disconnect" ||
      argv[1] === "update" ||
      argv[1] === "upgrade"
    ) {
      command = argv[1] === "upgrade" ? "update" : argv[1];
      startIdx = 2;
    } else {
      command = "web";
      startIdx = 1;
    }
  } else if (
    argv[0] === "init" ||
    argv[0] === "setup" ||
    argv[0] === "print-mcp" ||
    argv[0] === "mcp" ||
    argv[0] === "connect" ||
    argv[0] === "disconnect" ||
    argv[0] === "open" ||
    argv[0] === "web" ||
    argv[0] === "update" ||
    argv[0] === "upgrade"
  ) {
    command = argv[0] === "upgrade" ? "update" : argv[0];
    startIdx = 1;
  }

  let vaultPath =
    process.env.HIVEMD_VAULT_PATH ??
    path.join(process.cwd(), ".hivemd", "vault");
  let repoRoot = process.env.HIVEMD_REPO_ROOT ?? process.cwd();
  let agentId = process.env.HIVEMD_AGENT_ID ?? "antigravity";
  let watch = true;
  let http = false;
  let port = Number.parseInt(process.env.HIVEMD_MCP_PORT ?? "4315", 10);
  let host = process.env.HIVEMD_MCP_HOST ?? "127.0.0.1";
  let remoteUrl: string | undefined;
  let token: string | undefined;
  let ides: IdeTargetId[] | undefined;
  let scope: "global" | "project" | "both" = "global";
  let dryRun = false;
  let nonInteractive = false;

  for (let i = startIdx; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === "--vault" && next) {
      vaultPath = next;
      i += 1;
    } else if (arg === "--repo" && next) {
      repoRoot = next;
      i += 1;
    } else if (arg === "--agent" && next) {
      agentId = next;
      i += 1;
    } else if (arg === "--no-watch") {
      watch = false;
    } else if (arg === "--http") {
      http = true;
    } else if (arg === "--host" && next) {
      host = next;
      i += 1;
    } else if (arg === "--port" && next) {
      const parsed = Number.parseInt(next, 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        port = parsed;
      }
      i += 1;
    } else if (arg === "--url" && next) {
      remoteUrl = next;
      i += 1;
    } else if (arg === "--token" && next) {
      token = next;
      i += 1;
    } else if (arg === "--ide" && next) {
      ides = next
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean) as IdeTargetId[];
      i += 1;
    } else if (
      arg === "--scope" &&
      (next === "global" || next === "project" || next === "both")
    ) {
      scope = next;
      i += 1;
    } else if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--non-interactive" || arg === "-y") {
      nonInteractive = true;
    } else if (arg === "--version" || arg === "-v") {
      command = "version";
    }
  }

  return {
    command,
    vaultPath: path.resolve(vaultPath),
    repoRoot: path.resolve(repoRoot),
    agentId,
    watch,
    http,
    port,
    host,
    remoteUrl,
    token,
    ides,
    scope,
    dryRun,
    nonInteractive,
  };
}

async function ensureVaultFolders(vaultPath: string): Promise<void> {
  await mkdir(vaultPath, { recursive: true });
  for (const dir of ["clusters", "knowledge", "tasks", "logs"]) {
    await mkdir(path.join(vaultPath, dir), { recursive: true });
  }
}

function buildMcpClientConfig(opts: {
  vaultPath: string;
  remoteUrl?: string;
  token?: string;
}) {
  if (opts.remoteUrl) {
    const cleanUrl = opts.remoteUrl.replace(/\/+$/, "");
    const mcpUrl = cleanUrl.endsWith("/mcp") ? cleanUrl : `${cleanUrl}/api/mcp`;
    return {
      mcpServers: {
        hivemd: {
          url: mcpUrl,
          headers: {
            Authorization: `Bearer ${opts.token ?? "<YOUR_HMD_AGENT_TOKEN>"}`,
          },
        },
      },
    };
  }

  return {
    mcpServers: {
      hivemd: {
        command: "npx",
        args: ["-y", "hivemd@latest", "--vault", opts.vaultPath],
      },
    },
  };
}

function launchBrowser(targetUrl: string): void {
  let parsed: URL;
  try {
    parsed = new URL(targetUrl);
  } catch {
    throw new Error(`Invalid URL: ${targetUrl}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Refusing to open non-HTTP(S) URL: ${targetUrl}`);
  }
  if (/[\s\r\n\0`$&|;<>()]/.test(targetUrl)) {
    throw new Error(`Invalid characters in URL: ${targetUrl}`);
  }
  const opener =
    process.platform === "darwin"
      ? { cmd: "open", args: [targetUrl] }
      : process.platform === "win32"
        ? { cmd: "cmd", args: ["/c", "start", "", targetUrl] }
        : { cmd: "xdg-open", args: [targetUrl] };
  try {
    const child = spawn(opener.cmd, opener.args, {
      detached: true,
      stdio: "ignore",
    });
    child.unref();
  } catch {
    // Ignore if headless environment has no browser opener
  }
}

async function main(): Promise<void> {
  applyLegacyProcessEnv();
  const opts = parseCliArgs(process.argv.slice(2));

  if (opts.command === "version") {
    console.log(resolveCurrentVersion());
    return;
  }

  if (opts.command === "init" || opts.command === "setup") {
    if (!opts.nonInteractive && process.stdin.isTTY && process.stdout.isTTY) {
      await runInteractiveInitWizard({
        defaultVaultPath: opts.vaultPath,
        projectRoot: opts.repoRoot,
      });
      return;
    }
    await initializeVaultDirectory(opts.vaultPath);
    const configJson = buildMcpClientConfig({ vaultPath: opts.vaultPath });
    console.log(`Initialized clean HiveMD vault at: ${opts.vaultPath}`);
    console.log(
      "\nRun `npx -y hivemd connect` to auto-connect IDEs, or paste manually:\n"
    );
    console.log(JSON.stringify(configJson, null, 2));
    return;
  }

  if (opts.command === "print-mcp") {
    const configJson = buildMcpClientConfig({
      vaultPath: opts.vaultPath,
      remoteUrl: opts.remoteUrl,
      token: opts.token,
    });
    console.log(JSON.stringify(configJson, null, 2));
    return;
  }

  if (opts.command === "open" && opts.remoteUrl) {
    launchBrowser(opts.remoteUrl);
    console.log(`Opening HiveMD in browser: ${opts.remoteUrl}`);
    return;
  }

  if (opts.command === "update") {
    const currentVersion = resolveCurrentVersion();
    const info = await checkForUpdates({
      currentVersion,
      packageName: process.env.HIVEMD_NPM_PACKAGE ?? "hivemd",
      githubRepo: process.env.HIVEMD_UPDATE_REPO,
      forceRefresh: true,
    });

    if (info.source === "offline") {
      console.error("Unable to check for updates (registry unreachable).");
      process.exit(1);
    }

    if (!info.updateAvailable) {
      console.log(`HiveMD is already up to date (v${info.currentVersion}).`);
      return;
    }

    console.log(
      `Update available: v${info.currentVersion} -> v${info.latestVersion}${info.releaseUrl ? ` (${info.releaseUrl})` : ""}`
    );

    if (opts.dryRun) {
      console.log(`Dry run: would run "${info.updateCommand}"`);
      return;
    }

    // Update HiveMD's own checkout (not whatever project the user is in).
    const sourceCheckout = resolveHivemdSourceCheckout({
      fallbackDirs: [process.cwd()],
    });
    if (sourceCheckout) {
      const installGlobalScript = path.join(sourceCheckout, "scripts", "install-global.mjs");
      console.log(`Detected HiveMD Git workspace at ${sourceCheckout} — running git pull --ff-only && pnpm install && pnpm build...`);
      const winShell = process.platform === "win32";
      const run = { stdio: "inherit" as const, shell: winShell, cwd: sourceCheckout };
      const pull = spawnSync("git", ["pull", "--ff-only"], run);
      if (pull.status !== 0) process.exit(pull.status ?? 1);
      const install = spawnSync("pnpm", ["install"], run);
      if (install.status !== 0) process.exit(install.status ?? 1);
      const build = spawnSync("pnpm", ["build"], run);
      if (build.status !== 0) process.exit(build.status ?? 1);
      console.log("Syncing global hivemd CLI from local build...");
      const syncRes = spawnSync(
        "node",
        [installGlobalScript, "--skip-web-build"],
        run
      );
      if (syncRes.status !== 0) process.exit(syncRes.status ?? 1);
    } else {
      const pkgName = process.env.HIVEMD_NPM_PACKAGE ?? "hivemd";
      console.log(`Installing latest ${pkgName} globally via npm...`);
      const res = spawnSync("npm", ["install", "-g", `${pkgName}@latest`], {
        stdio: "inherit",
        shell: process.platform === "win32",
      });
      if (res.status !== 0) process.exit(res.status ?? 1);
    }
    console.log("HiveMD updated successfully. Restart any running server to apply.");
    return;
  }

  if (opts.command === "connect" || opts.command === "disconnect") {
    const isRemove = opts.command === "disconnect";
    if (!isRemove && !opts.remoteUrl) {
      await ensureVaultFolders(opts.vaultPath);
    }
    const results = await connectIdes({
      targets: opts.ides,
      scope: opts.scope,
      vaultPath: opts.vaultPath,
      remoteUrl: opts.remoteUrl,
      token: opts.token,
      dryRun: opts.dryRun,
      remove: isRemove,
      projectRoot: opts.repoRoot,
    });
    console.log(JSON.stringify({ results }, null, 2));
    return;
  }

  await ensureVaultFolders(opts.vaultPath);

  const service = new HivemdService({
    vaultPath: opts.vaultPath,
    repoRoot: opts.repoRoot,
    databaseUrl: process.env.DATABASE_URL,
    defaultAgentId: opts.agentId,
    onError: (err, relPath) => {
      console.error(
        `[hivemd-mcp] sync error${relPath ? ` (${relPath})` : ""}: ${err.message}`
      );
    },
  });

  await service.initialize();
  if (opts.watch) {
    await service.startWatching();
  }

  if (opts.command === "web" || opts.command === "open") {
    if (
      !isLoopbackHost(opts.host) &&
      process.env.HIVEMD_ALLOW_REMOTE_LOCAL_WEB !== "1"
    ) {
      throw new Error(
        `Refusing to bind unauthenticated local web dashboard on non-loopback host "${opts.host}". Use localhost/127.0.0.1 or set HIVEMD_ALLOW_REMOTE_LOCAL_WEB=1 if intentionally behind an authenticated reverse proxy.`
      );
    }
    const webPort =
      opts.port !== 4315
        ? opts.port
        : Number.parseInt(process.env.HIVEMD_API_PORT ?? "4310", 10) || 4310;
    const { server, port: boundPort } = await startLocalWebServer({
      service,
      host: opts.host,
      port: webPort,
      repoRoot: opts.repoRoot,
    });

    const shutdownWeb = () => {
      server.close(() => {
        void service.close().finally(() => process.exit(0));
      });
      server.closeAllConnections?.();
    };
    process.on("SIGINT", () => void shutdownWeb());
    process.on("SIGTERM", () => void shutdownWeb());

    const localAppUrl = `http://localhost:${boundPort}/app`;
    console.log(
      `\nHiveMD Local Web Dashboard ready -> ${localAppUrl} (vault: ${opts.vaultPath})\nPress Ctrl+C to stop.`
    );
    if (opts.command === "open") {
      launchBrowser(localAppUrl);
    }
    return;
  }

  if (opts.http) {
    const authToken =
      process.env.HIVEMD_MCP_AUTH_TOKEN?.trim() ||
      process.env.HIVEMD_AGENT_API_TOKEN?.trim() ||
      undefined;

    if (!isLoopbackHost(opts.host) && !authToken) {
      throw new Error(
        `Refusing to bind MCP HTTP server on non-loopback host "${opts.host}" without HIVEMD_MCP_AUTH_TOKEN or HIVEMD_AGENT_API_TOKEN.`
      );
    }

    const allowedHosts = isLoopbackHost(opts.host)
      ? [
          "127.0.0.1",
          "localhost",
          "hivemd.localhost",
          "[::1]",
          `127.0.0.1:${opts.port}`,
          `localhost:${opts.port}`,
          `hivemd.localhost:${opts.port}`,
          `[::1]:${opts.port}`,
        ]
      : undefined;

    const allowedOrigins = isLoopbackHost(opts.host)
      ? [
          `http://127.0.0.1:${opts.port}`,
          `http://localhost:${opts.port}`,
          `http://hivemd.localhost:${opts.port}`,
          `http://[::1]:${opts.port}`,
        ]
      : undefined;

    const httpServer = createServer((req, res) => {
      const urlPath = (req.url ?? "/").split("?")[0];
      if (urlPath === "/mcp" || urlPath === "/api/mcp") {
        void handleHivemdMcpHttpRequest(service, req, res, undefined, {
          allowedHosts,
          allowedOrigins,
          expectedBearerToken: authToken,
        }).catch((err) => {
          console.error("[hivemd-mcp] http error:", err);
          if (!res.headersSent) {
            res.statusCode = 500;
            res.end("Internal MCP Error");
          }
        });
        return;
      }
      res.statusCode = 404;
      res.end("Not Found");
    });

    await new Promise<void>((resolve) => {
      httpServer.listen(opts.port, opts.host, () => resolve());
    });
    console.error(
      `[hivemd-mcp] streamable-http ready at http://${opts.host}:${opts.port}/mcp (agent=${opts.agentId}, vault=${opts.vaultPath})`
    );

    const shutdownHttp = async () => {
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
      await service.close().catch(() => undefined);
      process.exit(0);
    };
    process.once("SIGINT", () => void shutdownHttp());
    process.once("SIGTERM", () => void shutdownHttp());
    return;
  }

  const server = createHivemdMcpServer(service);
  const transport = new StdioServerTransport();
  await server.connect(transport);

  console.error(
    `[hivemd-mcp] ready (agent=${opts.agentId}, vault=${opts.vaultPath}, watch=${opts.watch})`
  );

  const shutdown = async () => {
    await server.close().catch(() => undefined);
    await service.close().catch(() => undefined);
    process.exit(0);
  };

  process.once("SIGINT", () => void shutdown());
  process.once("SIGTERM", () => void shutdown());
}

main().catch((error) => {
  console.error("[hivemd-mcp] fatal:", error);
  process.exit(1);
});
