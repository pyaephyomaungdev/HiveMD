#!/usr/bin/env node
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { emitKeypressEvents } from "node:readline";
import { createInterface } from "node:readline/promises";

function parseArgs(argv) {
  let mode = null;
  let vault = path.resolve("./.hivemd/vault");
  let nonInteractive = false;
  let execute = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg?.startsWith("--mode=")) {
      mode = arg.slice("--mode=".length).trim();
    } else if (arg === "--mode" && argv[i + 1]) {
      mode = argv[i + 1];
      i += 1;
    } else if (arg?.startsWith("--vault=")) {
      vault = path.resolve(arg.slice("--vault=".length));
    } else if (arg === "--vault" && argv[i + 1]) {
      vault = path.resolve(argv[i + 1]);
      i += 1;
    } else if (arg === "--non-interactive") {
      nonInteractive = true;
    } else if (arg === "--execute") {
      execute = true;
    }
  }
  return { mode, vault, nonInteractive, execute };
}

function generateToken(prefix) {
  return `${prefix}_${randomBytes(24).toString("base64url")}`;
}

async function loadIdeConnector() {
  const distPath = path.resolve(
    import.meta.dirname,
    "../packages/mcp-server/dist/ide-connect.js"
  );
  if (!existsSync(distPath)) return null;
  try {
    return await import(distPath);
  } catch {
    return null;
  }
}

async function selectPrompt(title, options) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    return options[0].value;
  }

  let cursor = 0;
  emitKeypressEvents(process.stdin);
  process.stdin.setRawMode(true);
  process.stdin.resume();

  const render = (first = false) => {
    if (!first) {
      process.stdout.write(`\x1b[${options.length + 2}A`);
    }
    process.stdout.write(`\x1b[2K\x1b[1m${title}\x1b[0m\n`);
    process.stdout.write(
      `\x1b[2K\x1b[2m(Use ↑/↓ arrows, Enter to select)\x1b[0m\n`
    );
    for (let i = 0; i < options.length; i += 1) {
      const opt = options[i];
      const pointer = i === cursor ? "\x1b[36m❯\x1b[0m" : " ";
      const label = i === cursor ? `\x1b[1m${opt.label}\x1b[0m` : opt.label;
      const hint = opt.hint ? ` \x1b[2m— ${opt.hint}\x1b[0m` : "";
      process.stdout.write(`\x1b[2K  ${pointer} ${label}${hint}\n`);
    }
  };

  render(true);

  return new Promise((resolve) => {
    const onKeypress = (_str, key) => {
      if (key?.name === "up" || key?.name === "k") {
        cursor = (cursor - 1 + options.length) % options.length;
        render();
      } else if (key?.name === "down" || key?.name === "j") {
        cursor = (cursor + 1) % options.length;
        render();
      } else if (key?.name === "return" || key?.name === "enter") {
        cleanup();
        resolve(options[cursor].value);
      } else if (key?.ctrl && key?.name === "c") {
        cleanup();
        process.exit(130);
      }
    };

    const cleanup = () => {
      process.stdin.removeListener("keypress", onKeypress);
      process.stdin.setRawMode(false);
      process.stdin.pause();
    };

    process.stdin.on("keypress", onKeypress);
  });
}

async function multiSelectPrompt(title, items) {
  if (!process.stdin.isTTY || !process.stdout.isTTY || items.length === 0) {
    return items.filter((i) => i.checked).map((i) => i.value);
  }

  let cursor = 0;
  const selected = new Set(items.filter((i) => i.checked).map((i) => i.value));
  emitKeypressEvents(process.stdin);
  process.stdin.setRawMode(true);
  process.stdin.resume();

  const render = (first = false) => {
    if (!first) {
      process.stdout.write(`\x1b[${items.length + 2}A`);
    }
    process.stdout.write(`\x1b[2K\x1b[1m${title}\x1b[0m\n`);
    process.stdout.write(
      `\x1b[2K\x1b[2m(↑/↓ move, Space toggle, a all, Enter confirm)\x1b[0m\n`
    );
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      const pointer = i === cursor ? "\x1b[36m❯\x1b[0m" : " ";
      const box = selected.has(item.value) ? "\x1b[32m◉\x1b[0m" : "◯";
      const hint = item.hint ? ` \x1b[2m(${item.hint})\x1b[0m` : "";
      process.stdout.write(`\x1b[2K  ${pointer} ${box} ${item.label}${hint}\n`);
    }
  };

  render(true);

  return new Promise((resolve) => {
    const onKeypress = (str, key) => {
      if (key?.name === "up" || key?.name === "k") {
        cursor = (cursor - 1 + items.length) % items.length;
        render();
      } else if (key?.name === "down" || key?.name === "j") {
        cursor = (cursor + 1) % items.length;
        render();
      } else if (key?.name === "space") {
        const val = items[cursor].value;
        if (selected.has(val)) selected.delete(val);
        else selected.add(val);
        render();
      } else if (str === "a") {
        if (selected.size === items.length) selected.clear();
        else items.forEach((it) => selected.add(it.value));
        render();
      } else if (key?.name === "return" || key?.name === "enter") {
        cleanup();
        resolve([...selected]);
      } else if (key?.ctrl && key?.name === "c") {
        cleanup();
        process.exit(130);
      }
    };

    const cleanup = () => {
      process.stdin.removeListener("keypress", onKeypress);
      process.stdin.setRawMode(false);
      process.stdin.pause();
    };

    process.stdin.on("keypress", onKeypress);
  });
}

async function promptConnectIdes({ vaultDir, remoteUrl, token, nonInteractive }) {
  const connector = await loadIdeConnector();
  if (!connector) return;

  const detected = await connector.detectInstalledIdes({
    projectRoot: process.cwd(),
  });
  const globalIdes = detected.filter((d) => d.scope === "global");
  if (globalIdes.length === 0) return;

  let chosenTargets = globalIdes.filter((d) => d.detected).map((d) => d.id);
  if (!nonInteractive && process.stdin.isTTY && process.stdout.isTTY) {
    console.log("");
    chosenTargets = await multiSelectPrompt(
      "Select IDEs to auto-connect with HiveMD MCP:",
      globalIdes.map((ide) => ({
        value: ide.id,
        label: ide.label,
        checked: ide.detected,
        hint: ide.connected
          ? "already connected"
          : ide.detected
            ? "detected"
            : "not found",
      }))
    );
  }

  if (chosenTargets.length === 0) {
    console.log("\nSkipped IDE auto-registration.");
    return;
  }

  if (nonInteractive) {
    // In non-interactive smoke runs, never mutate the user's real home configs
    return;
  }

  const results = await connector.connectIdes({
    targets: chosenTargets,
    scope: "global",
    vaultPath: vaultDir,
    remoteUrl,
    token,
    projectRoot: process.cwd(),
  });

  const connected = results.filter((r) => r.action === "connected");
  if (connected.length > 0) {
    console.log("\nAuto-connected IDEs (with .bak backups):");
    for (const r of connected) {
      console.log(`  ✓ ${r.label} -> ${r.configPath}`);
      if (r.workflowPath) {
        console.log(`    └─ /next-hivemd workflow -> ${r.workflowPath}`);
      }
    }
  }
}

function linkGlobalCli(nonInteractive) {
  if (nonInteractive) return;
  const mcpDir = path.resolve(import.meta.dirname, "../packages/mcp-server");
  const cliDist = path.join(mcpDir, "dist", "cli.js");
  if (!existsSync(cliDist)) {
    console.log(
      "\nSkipping global CLI link (run `pnpm build && pnpm run link:cli` after building)."
    );
    return;
  }
  try {
    chmodSync(cliDist, 0o755);
  } catch {
    // Ignore chmod failures on Windows/restricted FS
  }

  const pnpmLink = spawnSync("pnpm", ["link", "--global"], {
    cwd: mcpDir,
    stdio: "pipe",
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  if (pnpmLink.status === 0) {
    console.log("\n✓ Linked global CLI command: `hivemd` (try `hivemd update` or `hivemd open`)");
    return;
  }

  const npmLink = spawnSync("npm", ["link"], {
    cwd: mcpDir,
    stdio: "pipe",
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  if (npmLink.status === 0) {
    console.log("\n✓ Linked global CLI command: `hivemd` via npm link");
    return;
  }

  console.log(
    "\nNote: Could not auto-link `hivemd` globally. Run `pnpm run link:cli` or `cd packages/mcp-server && pnpm link --global` manually."
  );
}

async function setupPersonal(vaultDir, nonInteractive) {
  await mkdir(vaultDir, { recursive: true });
  for (const dir of ["clusters", "knowledge", "tasks", "logs"]) {
    await mkdir(path.join(vaultDir, dir), { recursive: true });
  }
  const hivemarkDir = path.join(vaultDir, ".hivemark");
  await mkdir(hivemarkDir, { recursive: true });

  const configPath = path.join(hivemarkDir, "config.yaml");
  if (!existsSync(configPath)) {
    await writeFile(
      configPath,
      [
        "lease_ttl_minutes: 30",
        "model_tiers:",
        "  low_max_input_per_m: 1.0",
        "  medium_max_input_per_m: 5.0",
        "",
      ].join("\n"),
      "utf8"
    );
  }

  const gitignorePath = path.join(hivemarkDir, ".gitignore");
  if (!existsSync(gitignorePath)) {
    await writeFile(
      gitignorePath,
      [
        "# Local SQLite WAL state and model pricing cache (do not commit)",
        "hivemark.db",
        "hivemark.db-wal",
        "hivemark.db-shm",
        "model-cache.json",
        "",
      ].join("\n"),
      "utf8"
    );
  }

  console.log(`\n[Personal Lane — Zero Cloud, Offline SQLite WAL]`);
  console.log(`Vault ready at: ${vaultDir}`);

  linkGlobalCli(nonInteractive);
  await promptConnectIdes({ vaultDir, nonInteractive });

  console.log(`\nNext steps:`);
  console.log(`  1. Start HiveMD: pnpm run dev`);
  console.log(`  2. Open in browser: http://hivemd.localhost:4310 (or hivemd open)`);
  console.log(`  3. Update anytime: hivemd update`);
}

async function setupCloudflare(execute, nonInteractive) {
  const adminToken = generateToken("hmd_admin");
  console.log(`\n[Team Lane — Cloudflare Workers + D1 Free Tier ($0/mo)]`);
  console.log(
    `Generated 256-bit HIVEMARK_ADMIN_TOKEN (save securely):\n  ${adminToken}\n`
  );
  console.log("Deploy steps:");
  console.log("  1. npx wrangler login");
  console.log("  2. npx wrangler d1 create hivemd-db   # add database_id to wrangler.jsonc");
  console.log("  3. npx wrangler d1 migrations apply hivemd-db --remote");
  console.log("  4. pnpm --filter @hivemark/web build");
  console.log(
    "  5. printf '%s' '" +
      adminToken +
      "' | npx wrangler secret put HIVEMARK_ADMIN_TOKEN"
  );
  console.log("  6. npx wrangler deploy");

  if (execute) {
    console.log("\nBuilding @hivemark/web...");
    const buildRes = spawnSync("pnpm", ["--filter", "@hivemark/web", "build"], {
      stdio: "inherit",
      shell: process.platform === "win32",
    });
    if (buildRes.status !== 0) {
      process.exit(buildRes.status ?? 1);
    }
  }

  linkGlobalCli(nonInteractive);

  if (!nonInteractive && process.stdin.isTTY) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const workerUrl = (
      await rl.question(
        "\nOptional: Worker URL to connect your IDEs now (Enter to skip): "
      )
    ).trim();
    rl.close();
    if (workerUrl) {
      const mcpUrl = workerUrl.endsWith("/api/mcp")
        ? workerUrl
        : `${workerUrl.replace(/\/+$/, "")}/api/mcp`;
      await promptConnectIdes({
        vaultDir: process.cwd(),
        remoteUrl: mcpUrl,
        token: adminToken,
        nonInteractive,
      });
    }
  }
}

async function setupD1Local(nonInteractive) {
  const adminToken = generateToken("hmd_admin");
  const envContent = [
    "# HiveMD Team Lane — Git-Backed Vault + Remote Cloudflare D1",
    "HIVEMARK_API_HOST=127.0.0.1",
    "HIVEMARK_API_PORT=4310",
    "AUTH_MODE=token",
    `HIVEMARK_ADMIN_TOKEN=${adminToken}`,
    "HIVEMARK_CF_ACCOUNT_ID=<YOUR_CLOUDFLARE_ACCOUNT_ID>",
    "HIVEMARK_CF_D1_DATABASE_ID=<YOUR_D1_DATABASE_ID>",
    "HIVEMARK_CF_API_TOKEN=<YOUR_CLOUDFLARE_D1_API_TOKEN>",
    "",
  ].join("\n");
  if (existsSync(".env")) {
    copyFileSync(".env", ".env.bak");
    console.log("Backed up existing .env -> .env.bak");
  }
  await writeFile(".env", envContent, { mode: 0o600 });
  console.log("\n[Team Lane — Git Vault + Remote Cloudflare D1]");
  console.log("Wrote .env (mode 0600). Fill in HIVEMARK_CF_* and run: pnpm run dev");
  linkGlobalCli(nonInteractive);
  await promptConnectIdes({ vaultDir: process.cwd(), nonInteractive });
}

async function setupPostgres(nonInteractive) {
  const adminToken = generateToken("hmd_admin");
  const pgPassword = randomBytes(20).toString("base64url");
  const envContent = [
    "# HiveMD Team Lane — Self-Hosted Docker + PostgreSQL",
    "AUTH_MODE=token",
    `HIVEMARK_ADMIN_TOKEN=${adminToken}`,
    `POSTGRES_PASSWORD=${pgPassword}`,
    `DATABASE_URL=postgres://hivemd:${pgPassword}@postgres:5432/hivemd`,
    "HIVEMARK_CORS_ORIGINS=http://localhost:4310,http://hivemd.localhost:4310",
    "",
  ].join("\n");
  if (existsSync(".env")) {
    copyFileSync(".env", ".env.bak");
    console.log("Backed up existing .env -> .env.bak");
  }
  await writeFile(".env", envContent, { mode: 0o600 });
  console.log("\n[Team Lane — Self-Hosted Docker + PostgreSQL]");
  console.log("Wrote .env (mode 0600). Start with: docker compose up -d");
  linkGlobalCli(nonInteractive);
  await promptConnectIdes({
    vaultDir: process.cwd(),
    remoteUrl: "http://hivemd.localhost:4310/api/mcp",
    token: adminToken,
    nonInteractive,
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  let selectedMode = args.mode;

  if (!selectedMode && !args.nonInteractive) {
    console.log("\n\x1b[1mHiveMD Setup Wizard\x1b[0m\n");
    const lane = await selectPrompt("Choose your workspace lane:", [
      {
        value: "personal",
        label: "Personal Mode (Default)",
        hint: "Zero cloud, offline SQLite WAL, instant IDE MCP connect",
      },
      {
        value: "team",
        label: "Team Mode (Opt-In)",
        hint: "Switch to Cloudflare Free D1 or Docker Postgres lane",
      },
    ]);

    if (lane === "team") {
      console.log("");
      selectedMode = await selectPrompt("Choose your Team sync backend:", [
        {
          value: "cloudflare",
          label: "Cloudflare Workers + D1 ($0/mo)",
          hint: "Hosted web dashboard + D1 + remote /api/mcp",
        },
        {
          value: "d1-local",
          label: "Git Vault + Remote Cloudflare D1",
          hint: "Local .md files synced via Git + D1 task locks",
        },
        {
          value: "postgres",
          label: "Self-Hosted Docker + PostgreSQL 16",
          hint: "Single-command docker compose stack",
        },
      ]);
    } else {
      selectedMode = "personal";
    }
  }

  const mode = selectedMode ?? "personal";
  if (mode === "personal") {
    let targetVault = args.vault;
    if (!args.nonInteractive && process.stdin.isTTY) {
      const rl = createInterface({ input: process.stdin, output: process.stdout });
      const entered = (
        await rl.question(`\nVault folder [${args.vault}]: `)
      ).trim();
      rl.close();
      if (entered) targetVault = path.resolve(entered);
    }
    await setupPersonal(targetVault, args.nonInteractive);
  } else if (mode === "cloudflare") {
    await setupCloudflare(args.execute, args.nonInteractive);
  } else if (mode === "d1-local") {
    await setupD1Local(args.nonInteractive);
  } else if (mode === "postgres") {
    await setupPostgres(args.nonInteractive);
  } else {
    console.error(`Unknown mode: ${mode}`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("Setup failed:", err);
  process.exit(1);
});
