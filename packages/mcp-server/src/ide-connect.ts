import { existsSync } from "node:fs";
import {
  copyFile,
  mkdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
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
  workflowPath?: string;
}

interface IdeCandidate {
  id: IdeTargetId;
  label: string;
  scope: IdeConfigScope;
  configPath: string;
  markerPaths: string[];
  workflowPath: string;
  workflowFormat: "markdown" | "cursor-mdc" | "antigravity-skill";
}

const HIVEMD_WORKFLOW_MARKER = "# HiveMD `/next` Agent Workflow Rule";

const HIVEMD_NEXT_WORKFLOW_BODY = `${HIVEMD_WORKFLOW_MARKER}

When the user invokes \`/next\` (or asks you to pick up the next HiveMD task), follow this exact protocol:

1. **Claim a task:** Call \`claim_next_task\` with your \`current_model\` (and optional \`cluster\`).
   - Use \`list_tasks\` if you need to inspect backlog/claimed tasks first.
   - If \`claimed: false\`, report that no matching ready tasks remain and stop.
2. **Load Graph-Aware Context:** Call \`get_graph_context\` with \`task_id\` and \`depth: 1\` (use \`depth: 2\` only if you need broader architecture context). Use \`search_vault_notes\`, \`read_vault_note\`, or \`list_vault_tree\` if you need additional docs, and \`write_vault_note\` to document architecture notes under \`knowledge/\` or \`clusters/\`. Do NOT scan unrelated files.
3. **Execute & Verify:**
   - Implement the task objective cleanly.
   - Run the project's real test/typecheck/lint suite and record the exact passing summary.
   - Commit your changes cleanly in git (\`git commit\`).
4. **Complete or Handoff:**
   - If all requirements and tests pass: call \`complete_task\` with \`task_id\` and \`evidence: { git_commit: { commitSha }, test_output: { command, exitCode: 0, summary, passedCount } }\`.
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
            "name: next",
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
        ? path.join(antigravityConfigDir, "skills", "next", "SKILL.md")
        : path.join(antigravityLegacyDir, "global_workflows", "next.md"),
      workflowFormat: useModernAntigravity ? "antigravity-skill" : "markdown",
    },
    {
      id: "claude-code",
      label: "Claude Code",
      scope: "global",
      configPath: path.join(homeDir, ".claude.json"),
      markerPaths: [path.join(homeDir, ".claude"), path.join(homeDir, ".claude.json")],
      workflowPath: path.join(homeDir, ".claude", "commands", "next.md"),
      workflowFormat: "markdown",
    },
    {
      id: "claude-code",
      label: "Claude Code (Project)",
      scope: "project",
      configPath: path.join(projectRoot, ".mcp.json"),
      markerPaths: [path.join(projectRoot, ".mcp.json")],
      workflowPath: path.join(projectRoot, ".claude", "commands", "next.md"),
      workflowFormat: "markdown",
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
      workflowPath: path.join(homeDir, ".cursor", "commands", "next.md"),
      workflowFormat: "markdown",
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
      workflowPath: path.join(
        projectRoot,
        ".cursor",
        "rules",
        "hivemd-next.mdc"
      ),
      workflowFormat: "cursor-mdc",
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
      workflowPath: path.join(homeDir, ".zcode", "workflows", "next.md"),
      workflowFormat: "markdown",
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
      workflowPath: path.join(projectRoot, ".zcode", "workflows", "next.md"),
      workflowFormat: "markdown",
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
        args: ["-y", "hivemd@latest", "--vault", path.resolve(options.vaultPath)],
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
    });
  }

  return results;
}
