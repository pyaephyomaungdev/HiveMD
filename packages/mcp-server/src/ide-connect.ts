import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export type IdeTargetId = "antigravity" | "claude-code" | "cursor" | "zcode";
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
}

interface IdeCandidate {
  id: IdeTargetId;
  label: string;
  scope: IdeConfigScope;
  configPath: string;
  markerPaths: string[];
}

function getIdeCandidates(homeDir: string, projectRoot: string): IdeCandidate[] {
  return [
    {
      id: "antigravity",
      label: "Antigravity",
      scope: "global",
      configPath: path.join(homeDir, ".gemini", "antigravity", "mcp_config.json"),
      markerPaths: [
        path.join(homeDir, ".gemini", "antigravity"),
        path.join(homeDir, ".gemini", "antigravity", "mcp_config.json"),
      ],
    },
    {
      id: "claude-code",
      label: "Claude Code",
      scope: "global",
      configPath: path.join(homeDir, ".claude.json"),
      markerPaths: [path.join(homeDir, ".claude"), path.join(homeDir, ".claude.json")],
    },
    {
      id: "claude-code",
      label: "Claude Code (Project)",
      scope: "project",
      configPath: path.join(projectRoot, ".mcp.json"),
      markerPaths: [path.join(projectRoot, ".mcp.json")],
    },
    {
      id: "cursor",
      label: "Cursor",
      scope: "global",
      configPath: path.join(homeDir, ".cursor", "mcp.json"),
      markerPaths: [
        path.join(homeDir, ".cursor"),
        path.join(homeDir, ".cursor", "mcp.json"),
      ],
    },
    {
      id: "cursor",
      label: "Cursor (Project)",
      scope: "project",
      configPath: path.join(projectRoot, ".cursor", "mcp.json"),
      markerPaths: [
        path.join(projectRoot, ".cursor"),
        path.join(projectRoot, ".cursor", "mcp.json"),
      ],
    },
    {
      id: "zcode",
      label: "ZCode",
      scope: "global",
      configPath: path.join(homeDir, ".zcode", "mcp.json"),
      markerPaths: [
        path.join(homeDir, ".zcode"),
        path.join(homeDir, ".zcode", "mcp.json"),
      ],
    },
    {
      id: "zcode",
      label: "ZCode (Project)",
      scope: "project",
      configPath: path.join(projectRoot, ".zcode", "mcp.json"),
      markerPaths: [
        path.join(projectRoot, ".zcode"),
        path.join(projectRoot, ".zcode", "mcp.json"),
      ],
    },
  ];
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
        const json = await readJsonObjectSafe(c.configPath);
        const mcpServers = json.mcpServers;
        if (
          mcpServers &&
          typeof mcpServers === "object" &&
          !Array.isArray(mcpServers)
        ) {
          connected = Object.prototype.hasOwnProperty.call(mcpServers, serverName);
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

  const serverEntry = options.remoteUrl
    ? {
        url: options.remoteUrl,
        ...(options.token
          ? { headers: { Authorization: `Bearer ${options.token}` } }
          : {}),
      }
    : {
        command: "npx",
        args: ["-y", "hivemd", "--vault", path.resolve(options.vaultPath)],
      };

  const results: ConnectIdeResult[] = [];

  for (let i = 0; i < candidates.length; i += 1) {
    const c = candidates[i]!;
    const status = detectedList[i]!;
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

    const existing = await readJsonObjectSafe(c.configPath);
    const prevServers =
      existing.mcpServers &&
      typeof existing.mcpServers === "object" &&
      !Array.isArray(existing.mcpServers)
        ? { ...(existing.mcpServers as Record<string, unknown>) }
        : {};

    let backupPath: string | undefined;
    if (existsSync(c.configPath)) {
      backupPath = `${c.configPath}.bak`;
      await copyFile(c.configPath, backupPath);
    } else {
      await mkdir(path.dirname(c.configPath), { recursive: true });
    }

    if (options.remove) {
      if (!Object.prototype.hasOwnProperty.call(prevServers, serverName)) {
        results.push({
          id: c.id,
          label: c.label,
          scope: c.scope,
          configPath: c.configPath,
          action: "skipped",
        });
        continue;
      }
      delete prevServers[serverName];
    } else {
      prevServers[serverName] = serverEntry;
    }

    const nextJson = {
      ...existing,
      mcpServers: prevServers,
    };

    const tmpPath = `${c.configPath}.tmp-${process.pid}-${Date.now()}`;
    await writeFile(tmpPath, `${JSON.stringify(nextJson, null, 2)}\n`, {
      encoding: "utf8",
      mode: options.token ? 0o600 : 0o644,
    });
    await rename(tmpPath, c.configPath);

    results.push({
      id: c.id,
      label: c.label,
      scope: c.scope,
      configPath: c.configPath,
      action: options.remove ? "removed" : "connected",
      backupPath,
    });
  }

  return results;
}
