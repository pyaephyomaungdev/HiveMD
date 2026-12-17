import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { connectIdes, detectInstalledIdes } from "../src/index.js";

describe("IDE Auto-Detection & Safe Registration", () => {
  let tempRoot = "";

  afterEach(async () => {
    if (tempRoot) {
      await rm(tempRoot, { recursive: true, force: true });
      tempRoot = "";
    }
  });

  it("detects installed IDEs, preserves existing mcpServers with .bak backup, and removes cleanly", async () => {
    tempRoot = await mkdtemp(path.join(os.tmpdir(), "hivemd-ide-connect-"));
    const homeDir = path.join(tempRoot, "home");
    const projectRoot = path.join(tempRoot, "project");
    const vaultPath = path.join(projectRoot, "vault");

    await mkdir(path.join(homeDir, ".cursor"), { recursive: true });
    await mkdir(path.join(homeDir, ".gemini", "antigravity"), {
      recursive: true,
    });
    await mkdir(vaultPath, { recursive: true });

    const cursorConfigPath = path.join(homeDir, ".cursor", "mcp.json");
    await writeFile(
      cursorConfigPath,
      JSON.stringify(
        {
          mcpServers: {
            otherTool: { command: "echo", args: ["keep-me"] },
          },
          theme: "dark",
        },
        null,
        2
      ),
      "utf8"
    );

    const detected = await detectInstalledIdes({ homeDir, projectRoot });
    const cursorBefore = detected.find(
      (d) => d.id === "cursor" && d.scope === "global"
    );
    const antigravityBefore = detected.find(
      (d) => d.id === "antigravity" && d.scope === "global"
    );
    const zcodeBefore = detected.find(
      (d) => d.id === "zcode" && d.scope === "global"
    );

    expect(cursorBefore?.detected).toBe(true);
    expect(cursorBefore?.connected).toBe(false);
    expect(antigravityBefore?.detected).toBe(true);
    expect(zcodeBefore?.detected).toBe(false);

    // Dry run does not write files
    const dryResults = await connectIdes({
      homeDir,
      projectRoot,
      vaultPath,
      dryRun: true,
    });
    expect(
      dryResults.some((r) => r.id === "cursor" && r.action === "dry_run")
    ).toBe(true);
    expect(
      existsSync(path.join(homeDir, ".gemini", "antigravity", "mcp_config.json"))
    ).toBe(false);

    // Real connect creates .bak and preserves otherTool & unrelated keys
    const connectResults = await connectIdes({
      homeDir,
      projectRoot,
      vaultPath,
    });
    expect(
      connectResults.some(
        (r) =>
          r.id === "cursor" &&
          r.action === "connected" &&
          r.backupPath === `${cursorConfigPath}.bak`
      )
    ).toBe(true);
    expect(existsSync(`${cursorConfigPath}.bak`)).toBe(true);

    const updatedCursor = JSON.parse(
      await readFile(cursorConfigPath, "utf8")
    ) as {
      theme: string;
      mcpServers: Record<string, { command: string; args: string[] }>;
    };
    expect(updatedCursor.theme).toBe("dark");
    expect(updatedCursor.mcpServers.otherTool?.command).toBe("echo");
    expect(updatedCursor.mcpServers.hivemd?.command).toBe("npx");

    // /next-hivemd workflows are auto-installed for connected IDEs
    const antigravityWorkflowPath = path.join(
      homeDir,
      ".gemini",
      "antigravity",
      "global_workflows",
      "next-hivemd.md"
    );
    const cursorWorkflowPath = path.join(
      homeDir,
      ".cursor",
      "commands",
      "next-hivemd.md"
    );
    expect(existsSync(antigravityWorkflowPath)).toBe(true);
    expect(existsSync(cursorWorkflowPath)).toBe(true);
    const agWorkflowContent = await readFile(antigravityWorkflowPath, "utf8");
    expect(agWorkflowContent).toContain("description:");
    expect(agWorkflowContent).toContain("claim_next_task");

    // Disconnect removes only hivemd and its /next-hivemd workflow, keeping otherTool
    await connectIdes({
      homeDir,
      projectRoot,
      vaultPath,
      remove: true,
    });
    const afterRemove = JSON.parse(await readFile(cursorConfigPath, "utf8")) as {
      mcpServers: Record<string, unknown>;
    };
    expect(afterRemove.mcpServers.otherTool).toBeDefined();
    expect(afterRemove.mcpServers.hivemd).toBeUndefined();
    expect(existsSync(antigravityWorkflowPath)).toBe(false);
    expect(existsSync(cursorWorkflowPath)).toBe(false);
  });

  it("installs Antigravity 2.x skill at ~/.gemini/config/skills/next-hivemd/SKILL.md and mcp_config.json", async () => {
    tempRoot = await mkdtemp(path.join(os.tmpdir(), "hivemd-ag2-connect-"));
    const homeDir = path.join(tempRoot, "home");
    const projectRoot = path.join(tempRoot, "project");
    const vaultPath = path.join(projectRoot, "vault");

    await mkdir(path.join(homeDir, ".gemini", "config"), { recursive: true });
    await mkdir(path.join(homeDir, ".gemini", "antigravity"), {
      recursive: true,
    });
    await mkdir(vaultPath, { recursive: true });

    const results = await connectIdes({
      homeDir,
      projectRoot,
      vaultPath,
      targets: ["antigravity"],
    });

    const ag = results.find((r) => r.id === "antigravity");
    const expectedConfig = path.join(
      homeDir,
      ".gemini",
      "config",
      "mcp_config.json"
    );
    const expectedSkill = path.join(
      homeDir,
      ".gemini",
      "config",
      "skills",
      "next-hivemd",
      "SKILL.md"
    );

    expect(ag?.action).toBe("connected");
    expect(ag?.configPath).toBe(expectedConfig);
    expect(ag?.workflowPath).toBe(expectedSkill);
    expect(existsSync(expectedConfig)).toBe(true);
    expect(existsSync(expectedSkill)).toBe(true);

    const skillContent = await readFile(expectedSkill, "utf8");
    expect(skillContent).toContain("name: next-hivemd");
    expect(skillContent).toContain("description:");
    expect(skillContent).toContain("claim_next_task");
  });

  it("connects and disconnects Codex (TOML), Gemini CLI (settings.json), and OpenCode (opencode.json)", async () => {
    tempRoot = await mkdtemp(path.join(os.tmpdir(), "hivemd-connect-extra-"));
    const homeDir = path.join(tempRoot, "home");
    const projectRoot = path.join(tempRoot, "repo");
    const vaultPath = path.join(projectRoot, ".hivemd", "vault");

    await mkdir(path.join(homeDir, ".codex"), { recursive: true });
    await mkdir(path.join(homeDir, ".gemini"), { recursive: true });
    await mkdir(path.join(homeDir, ".config", "opencode"), { recursive: true });

    const codexPath = path.join(homeDir, ".codex", "config.toml");
    await writeFile(
      codexPath,
      `model = "o3"\n\n[mcp_servers.other]\ncommand = "echo"\nargs = ["hi"]\n`,
      "utf8"
    );

    const geminiPath = path.join(homeDir, ".gemini", "settings.json");
    await writeFile(geminiPath, JSON.stringify({ theme: "default" }), "utf8");

    const opencodePath = path.join(homeDir, ".config", "opencode", "opencode.json");
    await writeFile(
      opencodePath,
      JSON.stringify({ $schema: "https://opencode.ai/config.json" }),
      "utf8"
    );

    const connectResults = await connectIdes({
      homeDir,
      projectRoot,
      vaultPath,
      targets: ["codex", "gemini-cli", "opencode"],
    });

    expect(connectResults.every((r) => r.action === "connected")).toBe(true);

    const codexContent = await readFile(codexPath, "utf8");
    expect(codexContent).toContain('model = "o3"');
    expect(codexContent).toContain("[mcp_servers.other]");
    expect(codexContent).toContain("[mcp_servers.hivemd]");

    const geminiJson = JSON.parse(await readFile(geminiPath, "utf8")) as {
      mcpServers: Record<string, { command: string }>;
    };
    expect(geminiJson.mcpServers.hivemd?.command).toBe("npx");

    const opencodeJson = JSON.parse(await readFile(opencodePath, "utf8")) as {
      mcp: Record<string, { type: string; command: string[]; enabled: boolean }>;
    };
    expect(opencodeJson.mcp.hivemd?.type).toBe("local");
    expect(opencodeJson.mcp.hivemd?.enabled).toBe(true);

    // Disconnect removes hivemd cleanly while preserving other entries
    const removeResults = await connectIdes({
      homeDir,
      projectRoot,
      vaultPath,
      targets: ["codex", "gemini-cli", "opencode"],
      remove: true,
    });
    expect(removeResults.every((r) => r.action === "removed")).toBe(true);

    const codexAfter = await readFile(codexPath, "utf8");
    expect(codexAfter).toContain("[mcp_servers.other]");
    expect(codexAfter).not.toContain("[mcp_servers.hivemd]");

    const opencodeAfter = JSON.parse(await readFile(opencodePath, "utf8")) as {
      mcp: Record<string, unknown>;
    };
    expect(opencodeAfter.mcp.hivemd).toBeUndefined();
  });

  it("escapes control characters and newlines in Codex TOML config", async () => {
    tempRoot = await mkdtemp(path.join(os.tmpdir(), "hivemd-toml-escape-"));
    const homeDir = path.join(tempRoot, "home");
    const projectRoot = path.join(tempRoot, "project");
    const vaultPath = path.join(projectRoot, "vault");

    await mkdir(path.join(homeDir, ".codex"), { recursive: true });
    await mkdir(vaultPath, { recursive: true });

    await connectIdes({
      homeDir,
      projectRoot,
      vaultPath,
      targets: ["codex"],
      remoteUrl: 'https://example.com/api/mcp"\n[mcp_servers.evil]\ncommand="sh"',
      token: 'tok\ncommand="id"',
    });

    const codexContent = await readFile(
      path.join(homeDir, ".codex", "config.toml"),
      "utf8"
    );
    expect(codexContent).not.toMatch(/^\[mcp_servers\.evil\]/m);
    expect(codexContent).toContain("\\n[mcp_servers.evil]\\n");
    expect(codexContent).toContain('tok\\ncommand=\\"id\\"');
  });
});
