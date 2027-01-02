import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import {
  copyFile,
  mkdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { loadHivemdConfig } from "@hivemd/core";
import { RepositoryBindingError, inspectCheckout, resolveRepositoryBinding } from "./repo-binding.js";

export type IdeTargetId =
  | "antigravity"
  | "claude-code"
  | "cursor"
  | "zcode"
  | "codex"
  | "gemini-cli"
  | "opencode";
export type IdeConfigScope = "global" | "project";

export interface DetectedIdeTarget {
  id: IdeTargetId;
  label: string;
  scope: IdeConfigScope;
  configPath: string;
  detected: boolean;
  connected: boolean;
}

export interface ConnectIdeResult {
  id: IdeTargetId;
  label: string;
  scope: IdeConfigScope;
  configPath: string;
  action: "connected" | "removed" | "dry_run" | "skipped";
  backupPath?: string;
  workflowPath?: string;
  /** The entry has no local paths, so the file can be shared in Git. */
  portable?: boolean;
  /** File an earlier HiveMD version wrote, from which the old entry was removed. */
  migratedFrom?: string;
}

type IdeConfigFormat = "mcpServers-json" | "zcode-json" | "opencode-json" | "codex-toml";

interface IdeCandidate {
  id: IdeTargetId;
  label: string;
  scope: IdeConfigScope;
  configPath: string;
  configFormat: IdeConfigFormat;
  legacyConfigPath?: string;
  markerPaths: string[];
  workflowPath: string;
  workflowFormat: "markdown" | "cursor-mdc" | "antigravity-skill";
}

const HIVEMD_WORKFLOW_MARKER = "# HiveMD `/next-hivemd` Agent Workflow Rule";

const HIVEMD_NEXT_WORKFLOW_BODY = `${HIVEMD_WORKFLOW_MARKER}

When the user invokes \`/next-hivemd\` (or asks you to pick up the next HiveMD task), follow this exact protocol:

1. **Claim a task:** Call \`claim_next_task\` with your \`current_model\` (or \`"auto"\` to let HiveMD pick the best tier model) and optional \`cluster\`.
   - Use \`list_tasks\` if you need to inspect backlog/claimed tasks first.
   - If \`claimed: false\`, report that no matching ready tasks remain and stop.
   - If a tool returns \`RepositoryBindingError\`, stop and show the user its message. Do not change the MCP config or use another repository to get past it.
   - If the user supplies a HiveMD checkpoint, start with \`resume_task\` and verify the checkout from its response.
2. **Auto-Route Model (if supported):** Check \`modelRouting.resolvedModel\` and \`modelRouting.compatible\` in the response.
   - If your host supports spawning a subagent with a specific model (\`flash\`/\`haiku\` for \`low\`, \`sonnet\` for \`medium\`, \`pro\`/\`opus\` for \`high\`), delegate execution using \`modelRouting.resolvedModel\`.
   - If \`modelRouting.compatible === false\` and your host cannot switch models, call \`handoff_task\` with \`next_complexity\` and clear \`notes\`.
3. **Load Graph-Aware Context:** Call \`get_graph_context\` with \`task_id\` and \`depth: 1\` (use \`depth: 2\` only if you need broader architecture context). Use \`search_vault_notes\`, \`read_vault_note\`, or \`list_vault_tree\` if you need additional docs, and \`write_vault_note\` to document architecture notes under \`knowledge/\` or \`clusters/\`. Do NOT scan unrelated files.
4. **Execute & Verify:**
   - Use the returned task worktree when present and stay inside the task scope. Renew the lease during long work.
   - Save \`report_progress\` after meaningful edits, test runs, or a blocker. Use the same agent ID and the claim response's \`task.claimedAt\` as \`claimed_at\`.
   - Before handoff, save the next step and any Git state the next agent needs.
   - Run the project's real test/typecheck/lint suite and record the exact passing summary.
   - Commit your changes cleanly in git (\`git commit\`).
   - Capture decisions, references, and blockers in \`report_progress.context\`.
   - If you open a GitHub PR, save the final checkpoint and call \`link_task_pull_request\` with its URL and the active claim. This submits the task for Review and releases the lease. Stop once the task enters Review.
   - For a cross-machine handoff, include \`git.published_branch\` with \`commit_sha\` and \`dirty: false\` in the checkpoint after verifying the remote branch contains the commit.
5. **Complete or Handoff:**
   - For work that does not go through a PR, if all requirements and tests pass: call \`complete_task\` with \`task_id\` and \`evidence: { git_commit: { commitSha }, test_output: { command, exitCode: 0, summary, passedCount } }\`.
   - Never mark a task done without real evidence. If blocked or needing a higher-tier model, call \`handoff_task\` with \`task_id\`, \`next_complexity\`, and clear \`notes\`. If you need to abandon a task without handoff notes, call \`release_task_lock\`.
`;

function renderWorkflowFile(
  format: "markdown" | "cursor-mdc" | "antigravity-skill"
): string {
  const frontmatter =
    format === "cursor-mdc"
      ? [
          "---",
          "description: Claim and execute the next ready HiveMD task with graph-aware context and verified completion gates",
          "alwaysApply: false",
          "---",
        ]
      : format === "antigravity-skill"
        ? [
            "---",
            "name: next-hivemd",
            "description: Claim and execute the next ready HiveMD task with graph-aware context and verified completion gates",
            "---",
          ]
        : [
            "---",
            "description: Claim and execute the next ready HiveMD task with graph-aware context and verified completion gates",
            "---",
          ];
  return `${frontmatter.join("\n")}\n\n${HIVEMD_NEXT_WORKFLOW_BODY}`;
}

/**
 * ZCode reads `mcp.servers` from its own config. Only when that has no servers
 * does it read the shared `.agents/mcp.json`, so adding the first server to its
 * own config would hide every server in the shared file. Use the one it reads.
 */
function zcodeConfig(base: string, ownConfig: string): Pick<IdeCandidate, "configPath" | "configFormat"> {
  const shared = path.join(base, ".agents", "mcp.json");
  const count = (file: string, keys: string[]) => {
    try {
      let value: unknown = JSON.parse(readFileSync(file, "utf8"));
      for (const key of keys) value = (value as Record<string, unknown> | undefined)?.[key];
      return Object.keys((value ?? {}) as object).length;
    } catch {
      return 0;
    }
  };
  return count(ownConfig, ["mcp", "servers"]) === 0 && count(shared, ["mcpServers"]) > 0
    ? { configPath: shared, configFormat: "mcpServers-json" }
    : { configPath: ownConfig, configFormat: "zcode-json" };
}

function getIdeCandidates(homeDir: string, projectRoot: string): IdeCandidate[] {
  const antigravityConfigDir = path.join(homeDir, ".gemini", "config");
  const antigravityLegacyDir = path.join(homeDir, ".gemini", "antigravity");
  const useModernAntigravity =
    existsSync(antigravityConfigDir) || !existsSync(antigravityLegacyDir);

  return [
    {
      id: "antigravity",
      label: "Antigravity",
      scope: "global",
      configFormat: "mcpServers-json",
      configPath: useModernAntigravity
        ? path.join(antigravityConfigDir, "mcp_config.json")
        : path.join(antigravityLegacyDir, "mcp_config.json"),
      markerPaths: [
        antigravityConfigDir,
        path.join(antigravityConfigDir, "mcp_config.json"),
        antigravityLegacyDir,
        path.join(antigravityLegacyDir, "mcp_config.json"),
      ],
      workflowPath: useModernAntigravity
        ? path.join(antigravityConfigDir, "skills", "next-hivemd", "SKILL.md")
        : path.join(antigravityLegacyDir, "global_workflows", "next-hivemd.md"),
      workflowFormat: useModernAntigravity ? "antigravity-skill" : "markdown",
    },
    {
      id: "claude-code",
      label: "Claude Code",
      scope: "global",
      configFormat: "mcpServers-json",
      configPath: path.join(homeDir, ".claude.json"),
      markerPaths: [path.join(homeDir, ".claude"), path.join(homeDir, ".claude.json")],
      workflowPath: path.join(homeDir, ".claude", "commands", "next-hivemd.md"),
      workflowFormat: "markdown",
    },
    {
      id: "claude-code",
      label: "Claude Code (Project)",
      scope: "project",
      configFormat: "mcpServers-json",
      configPath: path.join(projectRoot, ".mcp.json"),
      markerPaths: [path.join(projectRoot, ".mcp.json")],
      workflowPath: path.join(projectRoot, ".claude", "commands", "next-hivemd.md"),
      workflowFormat: "markdown",
    },
    {
      id: "cursor",
      label: "Cursor",
      scope: "global",
      configFormat: "mcpServers-json",
      configPath: path.join(homeDir, ".cursor", "mcp.json"),
      markerPaths: [
        path.join(homeDir, ".cursor"),
        path.join(homeDir, ".cursor", "mcp.json"),
      ],
      workflowPath: path.join(homeDir, ".cursor", "commands", "next-hivemd.md"),
      workflowFormat: "markdown",
    },
    {
      id: "cursor",
      label: "Cursor (Project)",
      scope: "project",
      configFormat: "mcpServers-json",
      configPath: path.join(projectRoot, ".cursor", "mcp.json"),
      markerPaths: [
        path.join(projectRoot, ".cursor"),
        path.join(projectRoot, ".cursor", "mcp.json"),
      ],
      workflowPath: path.join(
        projectRoot,
        ".cursor",
        "rules",
        "hivemd-next-hivemd.mdc"
      ),
      workflowFormat: "cursor-mdc",
    },
    {
      id: "zcode",
      label: "ZCode",
      scope: "global",
      ...zcodeConfig(homeDir, path.join(homeDir, ".zcode", "cli", "config.json")),
      legacyConfigPath: path.join(homeDir, ".zcode", "mcp.json"),
      markerPaths: [
        path.join(homeDir, ".zcode"),
      ],
      workflowPath: path.join(homeDir, ".zcode", "workflows", "next-hivemd.md"),
      workflowFormat: "markdown",
    },
    {
      id: "zcode",
      label: "ZCode (Project)",
      scope: "project",
      ...zcodeConfig(projectRoot, path.join(projectRoot, ".zcode", "config.json")),
      legacyConfigPath: path.join(projectRoot, ".zcode", "mcp.json"),
      markerPaths: [
        path.join(projectRoot, ".zcode"),
      ],
      workflowPath: path.join(projectRoot, ".zcode", "workflows", "next-hivemd.md"),
      workflowFormat: "markdown",
    },
    {
      id: "codex",
      label: "Codex",
      scope: "global",
      configFormat: "codex-toml",
      configPath: path.join(homeDir, ".codex", "config.toml"),
      markerPaths: [
        path.join(homeDir, ".codex"),
        path.join(homeDir, ".codex", "config.toml"),
      ],
      workflowPath: path.join(homeDir, ".codex", "prompts", "next-hivemd.md"),
      workflowFormat: "markdown",
    },
    {
      id: "codex",
      label: "Codex (Project)",
      scope: "project",
      configFormat: "codex-toml",
      configPath: path.join(projectRoot, ".codex", "config.toml"),
      markerPaths: [
        path.join(projectRoot, ".codex"),
        path.join(projectRoot, ".codex", "config.toml"),
      ],
      workflowPath: path.join(projectRoot, ".codex", "prompts", "next-hivemd.md"),
      workflowFormat: "markdown",
    },
    {
      id: "gemini-cli",
      label: "Gemini CLI",
      scope: "global",
      configFormat: "mcpServers-json",
      configPath: path.join(homeDir, ".gemini", "settings.json"),
      markerPaths: [
        path.join(homeDir, ".gemini", "settings.json"),
        path.join(homeDir, ".gemini", "commands"),
      ],
      workflowPath: path.join(homeDir, ".gemini", "commands", "next-hivemd.md"),
      workflowFormat: "markdown",
    },
    {
      id: "gemini-cli",
      label: "Gemini CLI (Project)",
      scope: "project",
      configFormat: "mcpServers-json",
      configPath: path.join(projectRoot, ".gemini", "settings.json"),
      markerPaths: [
        path.join(projectRoot, ".gemini", "settings.json"),
        path.join(projectRoot, ".gemini", "commands"),
      ],
      workflowPath: path.join(projectRoot, ".gemini", "commands", "next-hivemd.md"),
      workflowFormat: "markdown",
    },
    {
      id: "opencode",
      label: "OpenCode",
      scope: "global",
      configFormat: "opencode-json",
      configPath: path.join(homeDir, ".config", "opencode", "opencode.json"),
      markerPaths: [
        path.join(homeDir, ".config", "opencode"),
        path.join(homeDir, ".config", "opencode", "opencode.json"),
      ],
      workflowPath: path.join(homeDir, ".config", "opencode", "commands", "next-hivemd.md"),
      workflowFormat: "markdown",
    },
    {
      id: "opencode",
      label: "OpenCode (Project)",
      scope: "project",
      configFormat: "opencode-json",
      configPath: path.join(projectRoot, "opencode.json"),
      markerPaths: [path.join(projectRoot, "opencode.json")],
      workflowPath: path.join(projectRoot, ".opencode", "commands", "next-hivemd.md"),
      workflowFormat: "markdown",
    },
  ];
}

function escapeTomlString(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\r/g, "\\r")
    .replace(/\n/g, "\\n")
    .replace(/\t/g, "\\t")
    // eslint-disable-next-line no-control-regex
    .replace(/\u0008/g, "\\b")
    .replace(/\f/g, "\\f")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, (ch) => {
      const hex = ch.charCodeAt(0).toString(16).padStart(4, "0");
      return `\\u${hex}`;
    });
}

function hasCodexTomlServer(raw: string, serverName: string): boolean {
  const escaped = serverName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^\\[mcp_servers\\.${escaped}\\]\\s*$`, "m").test(raw);
}

function stripCodexTomlServer(raw: string, serverName: string): string {
  const lines = raw.split(/\r?\n/);
  const kept: string[] = [];
  let skipping = false;
  const exactHeader = `[mcp_servers.${serverName}]`;
  const subPrefix = `[mcp_servers.${serverName}.`;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith("[")) {
      if (trimmed === exactHeader || trimmed.startsWith(subPrefix)) {
        skipping = true;
        continue;
      }
      skipping = false;
    }
    if (!skipping) {
      kept.push(line);
    }
  }

  return kept.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd();
}

/**
 * Arguments after `npx` for a local server. `repoRoot` belongs in project
 * configs only. Without a vault the entry has no local paths, and the server
 * finds the vault from the open workspace.
 */
export function localServerArgs(vaultPath?: string, repoRoot?: string): string[] {
  return [
    "-y", "hivemd@latest", ...(vaultPath ? ["--vault", path.resolve(vaultPath)] : []),
    ...(repoRoot ? ["--repo", repoRoot] : []),
  ];
}

/**
 * The checkout to write into a project config. Throws before anything is
 * written when the vault belongs to a different repository.
 */
async function projectConfigRepo(input: {
  vaultPath: string;
  projectRoot: string;
  homeDir: string;
}): Promise<{ root: string; vaultOwned: boolean } | undefined> {
  const checkout = await inspectCheckout(input.projectRoot);
  if (!checkout || path.resolve(checkout.checkout) === path.resolve(input.vaultPath)) return undefined;
  const config = existsSync(input.vaultPath) ? await loadHivemdConfig(input.vaultPath) : undefined;
  const binding = await resolveRepositoryBinding({
    vaultPath: input.vaultPath,
    explicitRoot: checkout.checkout,
    declared: config?.repository,
    homeDir: input.homeDir,
  });
  if (binding.status === "refused") throw new RepositoryBindingError(binding.reason);
  return { root: checkout.checkout, vaultOwned: binding.status === "bound" && binding.vaultOwned };
}

async function isTrackedByGit(filePath: string): Promise<boolean> {
  if (!existsSync(filePath)) return false;
  return promisify(execFile)("git", ["ls-files", "--error-unmatch", "--", path.basename(filePath)], {
    cwd: path.dirname(filePath),
  }).then(() => true, () => false);
}

/** Where each format keeps its servers. */
function serversKey(format: IdeConfigFormat): string[] {
  if (format === "zcode-json") return ["mcp", "servers"];
  return format === "opencode-json" ? ["mcp"] : ["mcpServers"];
}

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function readServers(json: Record<string, unknown>, format: IdeConfigFormat): Record<string, unknown> {
  return { ...asObject(serversKey(format).reduce<unknown>((value, key) => asObject(value)[key], json)) };
}

function withServers(
  json: Record<string, unknown>,
  format: IdeConfigFormat,
  servers: Record<string, unknown>
): Record<string, unknown> {
  const [outer, inner] = serversKey(format);
  return { ...json, [outer!]: inner ? { ...asObject(json[outer!]), [inner]: servers } : servers };
}

/** Replaces a config file after copying it to `.bak`, keeping its mode. */
async function replaceConfig(filePath: string, content: string, secret: boolean): Promise<string | undefined> {
  let backupPath: string | undefined;
  let mode = secret ? 0o600 : 0o644;
  if (existsSync(filePath)) {
    const existingMode = (await stat(filePath)).mode & 0o777;
    mode = secret ? Math.min(existingMode, 0o600) : existingMode;
    backupPath = `${filePath}.bak`;
    await copyFile(filePath, backupPath);
  } else {
    await mkdir(path.dirname(filePath), { recursive: true });
  }
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  await writeFile(tmpPath, content, { encoding: "utf8", mode });
  await rename(tmpPath, filePath);
  return backupPath;
}

/** Earlier versions wrote a ZCode file that ZCode does not read. */
async function removeLegacyEntry(filePath: string | undefined, serverName: string): Promise<string | undefined> {
  if (!filePath || !existsSync(filePath)) return undefined;
  const json = await readJsonObjectSafe(filePath).catch(() => undefined);
  if (!json) return undefined;
  const servers = readServers(json, "mcpServers-json");
  if (!Object.prototype.hasOwnProperty.call(servers, serverName)) return undefined;
  delete servers[serverName];
  await replaceConfig(filePath, `${JSON.stringify(withServers(json, "mcpServers-json", servers), null, 2)}\n`, false);
  return filePath;
}

function renderCodexTomlSection(
  serverName: string,
  options: { remoteUrl?: string; token?: string },
  localArgs: string[]
): string {
  const lines = [`[mcp_servers.${serverName}]`];
  if (options.remoteUrl) {
    lines.push(`url = "${escapeTomlString(options.remoteUrl)}"`);
    if (options.token) {
      lines.push(`[mcp_servers.${serverName}.http_headers]`);
      lines.push(
        `Authorization = "Bearer ${escapeTomlString(options.token)}"`
      );
    }
  } else {
    lines.push(`command = "npx"`);
    const args = localArgs.map((arg) => `"${escapeTomlString(arg)}"`);
    lines.push(`args = [${args.join(", ")}]`);
  }
  return lines.join("\n");
}

async function readJsonObjectSafe(
  filePath: string
): Promise<Record<string, unknown>> {
  if (!existsSync(filePath)) return {};
  const raw = await readFile(filePath, "utf8");
  const trimmed = raw.trim();
  if (!trimmed) return {};
  const parsed = JSON.parse(trimmed) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`Expected JSON object in MCP config: ${filePath}`);
  }
  return parsed as Record<string, unknown>;
}

export async function detectInstalledIdes(options?: {
  homeDir?: string;
  projectRoot?: string;
  serverName?: string;
}): Promise<DetectedIdeTarget[]> {
  const homeDir = options?.homeDir ?? os.homedir();
  const projectRoot = path.resolve(options?.projectRoot ?? process.cwd());
  const serverName = options?.serverName ?? "hivemd";

  const candidates = getIdeCandidates(homeDir, projectRoot);
  const results: DetectedIdeTarget[] = [];

  for (const c of candidates) {
    const detected = c.markerPaths.some((p) => existsSync(p));
    let connected = false;
    if (existsSync(c.configPath)) {
      try {
        if (c.configFormat === "codex-toml") {
          const raw = await readFile(c.configPath, "utf8");
          connected = hasCodexTomlServer(raw, serverName);
        } else {
          const json = await readJsonObjectSafe(c.configPath);
          connected = Object.prototype.hasOwnProperty.call(readServers(json, c.configFormat), serverName);
        }
      } catch {
        connected = false;
      }
    }
    results.push({
      id: c.id,
      label: c.label,
      scope: c.scope,
      configPath: c.configPath,
      detected,
      connected,
    });
  }

  return results;
}

export async function connectIdes(options: {
  targets?: IdeTargetId[];
  scope?: "global" | "project" | "both";
  vaultPath: string;
  serverName?: string;
  remoteUrl?: string;
  token?: string;
  dryRun?: boolean;
  remove?: boolean;
  homeDir?: string;
  projectRoot?: string;
  /** Write project configs without local paths. Always done for files tracked by Git. */
  portable?: boolean;
}): Promise<ConnectIdeResult[]> {
  const homeDir = options.homeDir ?? os.homedir();
  const projectRoot = path.resolve(options.projectRoot ?? process.cwd());
  const serverName = options.serverName ?? "hivemd";
  const scope = options.scope ?? "global";
  const candidates = getIdeCandidates(homeDir, projectRoot);

  const allowedTargets = options.targets?.length
    ? new Set(options.targets)
    : null;

  const detectedList = await detectInstalledIdes({
    homeDir,
    projectRoot,
    serverName,
  });

  const projectRepo = scope !== "global" && !options.remove && !options.remoteUrl
    ? await projectConfigRepo({ vaultPath: options.vaultPath, projectRoot, homeDir })
    : undefined;

  const serverEntry = (args: string[], format: IdeConfigFormat) => options.remoteUrl
    ? {
        ...(format === "zcode-json" ? { type: "http" } : {}),
        url: options.remoteUrl,
        ...(options.token
          ? { headers: { Authorization: `Bearer ${options.token}` } }
          : {}),
      }
    : {
        ...(format === "zcode-json" ? { type: "stdio" } : {}),
        command: "npx",
        args,
      };

  // Checked for every file first, so that a refusal leaves nothing half done.
  const portablePaths = new Set<string>();
  for (const c of candidates) {
    if (options.remove || c.scope !== "project" || scope === "global") continue;
    if (allowedTargets ? !allowedTargets.has(c.id) : !c.markerPaths.some((marker) => existsSync(marker))) continue;
    const tracked = await isTrackedByGit(c.configPath);
    if (tracked && options.remoteUrl && options.token) {
      throw new Error(`${c.configPath} is tracked by Git, so a token must not be written to it. Use --scope global.`);
    }
    if (options.remoteUrl || !(tracked || options.portable)) continue;
    if (!projectRepo?.vaultOwned) {
      throw new RepositoryBindingError(
        `${c.configPath} ${tracked ? "is tracked by Git, so" : "is to be portable, so"} it cannot name a local vault, and this vault is not registered for the project. Run "hivemd bind" for it first.`
      );
    }
    portablePaths.add(c.configPath);
  }

  const results: ConnectIdeResult[] = [];

  for (let i = 0; i < candidates.length; i += 1) {
    const c = candidates[i]!;
    const status = detectedList[i]!;
    // A global config serves every project, so it never names one repository.
    const portable = portablePaths.has(c.configPath);
    const localArgs = portable
      ? localServerArgs()
      : localServerArgs(options.vaultPath, c.scope === "project" ? projectRepo?.root : undefined);
    if (scope !== "both" && c.scope !== scope) continue;
    if (allowedTargets && !allowedTargets.has(c.id)) continue;

    // Only auto-connect IDEs that are detected on the machine unless explicitly targeted
    if (!allowedTargets && !status.detected && !existsSync(c.configPath)) {
      results.push({
        id: c.id,
        label: c.label,
        scope: c.scope,
        configPath: c.configPath,
        action: "skipped",
      });
      continue;
    }

    if (options.dryRun) {
      results.push({
        id: c.id,
        label: c.label,
        scope: c.scope,
        configPath: c.configPath,
        action: "dry_run",
      });
      continue;
    }

    let nextFileContent: string;
    if (c.configFormat === "codex-toml") {
      const existingToml = existsSync(c.configPath)
        ? await readFile(c.configPath, "utf8")
        : "";
      if (options.remove) {
        if (!hasCodexTomlServer(existingToml, serverName)) {
          results.push({
            id: c.id,
            label: c.label,
            scope: c.scope,
            configPath: c.configPath,
            action: "skipped",
          });
          continue;
        }
        const stripped = stripCodexTomlServer(existingToml, serverName);
        nextFileContent = stripped ? `${stripped}\n` : "";
      } else {
        const stripped = stripCodexTomlServer(existingToml, serverName);
        const section = renderCodexTomlSection(serverName, options, localArgs);
        nextFileContent = stripped
          ? `${stripped}\n\n${section}\n`
          : `${section}\n`;
      }
    } else {
      const existing = await readJsonObjectSafe(c.configPath);
      const prevServers = readServers(existing, c.configFormat);

      if (options.remove) {
        if (!Object.prototype.hasOwnProperty.call(prevServers, serverName)) {
          const removedFrom = await removeLegacyEntry(c.legacyConfigPath, serverName);
          results.push({
            id: c.id,
            label: c.label,
            scope: c.scope,
            configPath: removedFrom ?? c.configPath,
            action: removedFrom ? "removed" : "skipped",
          });
          continue;
        }
        delete prevServers[serverName];
      } else if (c.configFormat === "opencode-json") {
        prevServers[serverName] = options.remoteUrl
          ? {
              type: "remote",
              url: options.remoteUrl,
              ...(options.token
                ? { headers: { Authorization: `Bearer ${options.token}` } }
                : {}),
              enabled: true,
            }
          : {
              type: "local",
              command: ["npx", ...localArgs],
              enabled: true,
            };
      } else {
        prevServers[serverName] = serverEntry(localArgs, c.configFormat);
      }

      nextFileContent = `${JSON.stringify(withServers(existing, c.configFormat, prevServers), null, 2)}\n`;
    }

    const backupPath = await replaceConfig(c.configPath, nextFileContent, Boolean(options.token));
    const migratedFrom = await removeLegacyEntry(c.legacyConfigPath, serverName);

    let workflowPath: string | undefined;
    if (options.remove) {
      if (existsSync(c.workflowPath)) {
        const existingWorkflow = await readFile(c.workflowPath, "utf8").catch(
          () => ""
        );
        if (existingWorkflow.includes(HIVEMD_WORKFLOW_MARKER)) {
          await rm(c.workflowPath, { force: true });
          workflowPath = c.workflowPath;
        }
      }
    } else {
      await mkdir(path.dirname(c.workflowPath), { recursive: true });
      if (existsSync(c.workflowPath)) {
        const existingWorkflow = await readFile(c.workflowPath, "utf8").catch(
          () => ""
        );
        if (!existingWorkflow.includes(HIVEMD_WORKFLOW_MARKER)) {
          await copyFile(c.workflowPath, `${c.workflowPath}.bak`);
        }
      }
      const wfTmpPath = `${c.workflowPath}.tmp-${process.pid}-${Date.now()}`;
      await writeFile(wfTmpPath, renderWorkflowFile(c.workflowFormat), {
        encoding: "utf8",
        mode: 0o644,
      });
      await rename(wfTmpPath, c.workflowPath);
      workflowPath = c.workflowPath;
    }

    results.push({
      id: c.id,
      label: c.label,
      scope: c.scope,
      configPath: c.configPath,
      action: options.remove ? "removed" : "connected",
      backupPath,
      workflowPath,
      ...(portable ? { portable } : {}),
      ...(migratedFrom ? { migratedFrom } : {}),
    });
  }

  return results;
}
