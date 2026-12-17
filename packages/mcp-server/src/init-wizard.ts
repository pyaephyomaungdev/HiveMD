import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { emitKeypressEvents } from "node:readline";
import { createInterface } from "node:readline/promises";
import {
  connectIdes,
  detectInstalledIdes,
  type IdeTargetId,
} from "./ide-connect.js";

function generateToken(prefix: string): string {
  return `${prefix}_${randomBytes(24).toString("base64url")}`;
}

async function selectPrompt<T extends string>(
  title: string,
  options: Array<{ value: T; label: string; hint?: string }>
): Promise<T> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    return options[0]!.value;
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
      const opt = options[i]!;
      const pointer = i === cursor ? "\x1b[36m❯\x1b[0m" : " ";
      const label = i === cursor ? `\x1b[1m${opt.label}\x1b[0m` : opt.label;
      const hint = opt.hint ? ` \x1b[2m— ${opt.hint}\x1b[0m` : "";
      process.stdout.write(`\x1b[2K  ${pointer} ${label}${hint}\n`);
    }
  };

  render(true);

  return new Promise<T>((resolve) => {
    const cleanup = () => {
      process.stdin.removeListener("keypress", onKeypress);
      process.stdin.setRawMode(false);
      process.stdin.pause();
    };

    const onKeypress = (
      _str: string,
      key?: { name?: string; ctrl?: boolean }
    ) => {
      if (key?.name === "up" || key?.name === "k") {
        cursor = (cursor - 1 + options.length) % options.length;
        render();
      } else if (key?.name === "down" || key?.name === "j") {
        cursor = (cursor + 1) % options.length;
        render();
      } else if (key?.name === "return" || key?.name === "enter") {
        cleanup();
        resolve(options[cursor]!.value);
      } else if (key?.ctrl && key?.name === "c") {
        cleanup();
        process.exit(130);
      }
    };

    process.stdin.on("keypress", onKeypress);
  });
}

async function multiSelectPrompt<T extends string>(
  title: string,
  items: Array<{ value: T; label: string; checked: boolean; hint?: string }>
): Promise<T[]> {
  if (!process.stdin.isTTY || !process.stdout.isTTY || items.length === 0) {
    return items.filter((i) => i.checked).map((i) => i.value);
  }

  let cursor = 0;
  const selected = new Set<T>(
    items.filter((i) => i.checked).map((i) => i.value)
  );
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
      const item = items[i]!;
      const pointer = i === cursor ? "\x1b[36m❯\x1b[0m" : " ";
      const box = selected.has(item.value) ? "\x1b[32m◉\x1b[0m" : "◯";
      const hint = item.hint ? ` \x1b[2m(${item.hint})\x1b[0m` : "";
      process.stdout.write(`\x1b[2K  ${pointer} ${box} ${item.label}${hint}\n`);
    }
  };

  render(true);

  return new Promise<T[]>((resolve) => {
    const cleanup = () => {
      process.stdin.removeListener("keypress", onKeypress);
      process.stdin.setRawMode(false);
      process.stdin.pause();
    };

    const onKeypress = (
      str: string,
      key?: { name?: string; ctrl?: boolean }
    ) => {
      if (key?.name === "up" || key?.name === "k") {
        cursor = (cursor - 1 + items.length) % items.length;
        render();
      } else if (key?.name === "down" || key?.name === "j") {
        cursor = (cursor + 1) % items.length;
        render();
      } else if (key?.name === "space") {
        const val = items[cursor]!.value;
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

    process.stdin.on("keypress", onKeypress);
  });
}

async function promptConnectIdes(opts: {
  vaultDir: string;
  projectRoot: string;
  remoteUrl?: string;
  token?: string;
}): Promise<void> {
  const detected = await detectInstalledIdes({
    projectRoot: opts.projectRoot,
  });
  const globalIdes = detected.filter((d) => d.scope === "global");
  if (globalIdes.length === 0) return;

  console.log("");
  const chosenTargets = await multiSelectPrompt<IdeTargetId>(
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

  if (chosenTargets.length === 0) {
    console.log("\nSkipped IDE auto-registration.");
    return;
  }

  const results = await connectIdes({
    targets: chosenTargets,
    scope: "global",
    vaultPath: opts.vaultDir,
    remoteUrl: opts.remoteUrl,
    token: opts.token,
    projectRoot: opts.projectRoot,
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

function ensureGlobalCliInstalled(): void {
  const pkg = process.env.HIVEMARK_NPM_PACKAGE?.trim() || "hivemd";
  console.log(`\nInstalling global \`${pkg}\` CLI so \`hivemd run web\` works anywhere...`);
  const res = spawnSync("npm", ["install", "--global", `${pkg}@latest`], {
    stdio: "pipe",
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  if (res.status === 0) {
    console.log(`✓ Global CLI ready: \`hivemd run web\`, \`hivemd upgrade\`, \`hivemd connect\``);
  } else {
    console.log(
      `Note: Skipped global CLI install (offline or permissions). You can still run \`npx -y ${pkg}@latest run web\`.`
    );
  }
}

export async function initializeVaultDirectory(
  vaultPath: string
): Promise<void> {
  await mkdir(vaultPath, { recursive: true });
  for (const dir of ["clusters", "knowledge", "tasks", "logs"]) {
    await mkdir(path.join(vaultPath, dir), { recursive: true });
  }

  const hivemarkDir = path.join(vaultPath, ".hivemark");
  await mkdir(hivemarkDir, { recursive: true });

  const configPath = path.join(hivemarkDir, "config.yaml");
  if (!existsSync(configPath)) {
    await writeFile(
      configPath,
      [
        "lease_ttl_minutes: 30",
        "# Give each claimed task its own git worktree (.hivemd/worktrees/TASK-xxx)",
        "use_worktrees: false",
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
}

export async function runInteractiveInitWizard(opts: {
  defaultVaultPath: string;
  projectRoot: string;
}): Promise<void> {
  console.log("\n\x1b[1mHiveMD Setup Wizard\x1b[0m\n");

  const lane = await selectPrompt<"personal" | "team">(
    "Choose your workspace lane:",
    [
      {
        value: "personal",
        label: "Personal Mode (Default)",
        hint: "Zero cloud, offline SQLite WAL, instant IDE MCP connect",
      },
      {
        value: "team",
        label: "Team Mode (Opt-In)",
        hint: "Cloudflare Free D1 or Self-Hosted Docker Postgres",
      },
    ]
  );

  if (lane === "personal") {
    let targetVault = opts.defaultVaultPath;
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const entered = (
      await rl.question(`\nVault folder [${opts.defaultVaultPath}]: `)
    ).trim();
    rl.close();
    if (entered) {
      targetVault = path.resolve(entered);
    }

    await initializeVaultDirectory(targetVault);
    console.log(`\n[Personal Lane — Zero Cloud, Offline SQLite WAL]`);
    console.log(`✓ Clean vault ready at: ${targetVault} (0 default tasks)`);

    await promptConnectIdes({
      vaultDir: targetVault,
      projectRoot: opts.projectRoot,
    });

    ensureGlobalCliInstalled();

    console.log(`\nNext steps:`);
    console.log(
      `  1. Restart your connected IDE(s) to load the HiveMD MCP tools & /next-hivemd`
    );
    console.log(
      `  2. Open Local Web Dashboard anytime: hivemd run web (or npx -y hivemd@latest run web)`
    );
    console.log(
      `  3. Type /next-hivemd in chat to claim tasks, or ask your agent directly (e.g. "list my HiveMD tasks")`
    );
    console.log(
      `  4. Update anytime with: npx -y hivemd@latest init (or hivemd upgrade)\n`
    );
    return;
  }

  console.log("");
  const backend = await selectPrompt<"cloudflare" | "d1-local" | "postgres">(
    "Choose your Team sync backend:",
    [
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
    ]
  );

  const adminToken = generateToken("hmd_admin");

  if (backend === "cloudflare") {
    console.log(`\n[Team Lane — Cloudflare Workers + D1 Free Tier ($0/mo)]`);
    console.log(
      `Generated 256-bit HIVEMARK_ADMIN_TOKEN (save securely):\n  ${adminToken}\n`
    );
    console.log("Deploy steps:");
    console.log("  1. Clone repo & run: npx wrangler login");
    console.log("  2. npx wrangler d1 create hivemd-db");
    console.log("  3. npx wrangler d1 migrations apply hivemd-db --remote");
    console.log(
      `  4. printf '%s' '${adminToken}' | npx wrangler secret put HIVEMARK_ADMIN_TOKEN`
    );
    console.log("  5. npx wrangler deploy");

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
        vaultDir: opts.defaultVaultPath,
        projectRoot: opts.projectRoot,
        remoteUrl: mcpUrl,
        token: adminToken,
      });
    }
    return;
  }

  if (backend === "d1-local") {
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
    const envPath = path.join(opts.projectRoot, ".env");
    if (existsSync(envPath)) {
      await copyFile(envPath, `${envPath}.bak`);
      console.log("Backed up existing .env -> .env.bak");
    }
    await writeFile(envPath, envContent, {
      mode: 0o600,
    });
    console.log("\n[Team Lane — Git Vault + Remote Cloudflare D1]");
    console.log("✓ Wrote .env (mode 0600). Fill in HIVEMARK_CF_* values.");
    await promptConnectIdes({
      vaultDir: opts.defaultVaultPath,
      projectRoot: opts.projectRoot,
    });
    return;
  }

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
  const envPath = path.join(opts.projectRoot, ".env");
  if (existsSync(envPath)) {
    await copyFile(envPath, `${envPath}.bak`);
    console.log("Backed up existing .env -> .env.bak");
  }
  await writeFile(envPath, envContent, {
    mode: 0o600,
  });
  console.log("\n[Team Lane — Self-Hosted Docker + PostgreSQL]");
  console.log("✓ Wrote .env (mode 0600). Start with: docker compose up -d");
  await promptConnectIdes({
    vaultDir: opts.defaultVaultPath,
    projectRoot: opts.projectRoot,
    remoteUrl: "http://hivemd.localhost:4310/api/mcp",
    token: adminToken,
  });
}
