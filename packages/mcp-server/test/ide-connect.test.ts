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

    // /next workflows are auto-installed for connected IDEs
    const antigravityWorkflowPath = path.join(
      homeDir,
      ".gemini",
      "antigravity",
      "global_workflows",
      "next.md"
    );
    const cursorWorkflowPath = path.join(
      homeDir,
      ".cursor",
      "commands",
      "next.md"
    );
    expect(existsSync(antigravityWorkflowPath)).toBe(true);
    expect(existsSync(cursorWorkflowPath)).toBe(true);
    const agWorkflowContent = await readFile(antigravityWorkflowPath, "utf8");
    expect(agWorkflowContent).toContain("description:");
    expect(agWorkflowContent).toContain("claim_next_task");

    // Disconnect removes only hivemd and its /next workflow, keeping otherTool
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

  it("installs Antigravity 2.x skill at ~/.gemini/config/skills/next/SKILL.md and mcp_config.json", async () => {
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
      "next",
      "SKILL.md"
    );

    expect(ag?.action).toBe("connected");
    expect(ag?.configPath).toBe(expectedConfig);
    expect(ag?.workflowPath).toBe(expectedSkill);
    expect(existsSync(expectedConfig)).toBe(true);
    expect(existsSync(expectedSkill)).toBe(true);

    const skillContent = await readFile(expectedSkill, "utf8");
    expect(skillContent).toContain("name: next");
    expect(skillContent).toContain("description:");
    expect(skillContent).toContain("claim_next_task");
  });
});
