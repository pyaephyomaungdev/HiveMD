import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import {
  EvidenceGateError,
  assertTaskEvidenceValid,
  formatEvidenceMarkdown,
  upsertMarkdownSection,
  validateTaskEvidence,
  verifyGitCommit,
  verifyTestOutput,
} from "../src/index.js";

const execFileAsync = promisify(execFile);
const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function initGitRepoWithCommit(): Promise<{
  repoDir: string;
  commitSha: string;
}> {
  const repoDir = await makeTempDir("hm-git-");
  const gitEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: "Hivemark Test",
    GIT_AUTHOR_EMAIL: "test@hivemark.local",
    GIT_COMMITTER_NAME: "Hivemark Test",
    GIT_COMMITTER_EMAIL: "test@hivemark.local",
  };

  await execFileAsync("git", ["init"], { cwd: repoDir, env: gitEnv });
  await writeFile(path.join(repoDir, "auth.json"), '{"ok":true}\n', "utf8");
  await execFileAsync("git", ["add", "auth.json"], { cwd: repoDir, env: gitEnv });
  await execFileAsync("git", ["commit", "-m", "feat(i18n): add auth messages"], {
    cwd: repoDir,
    env: gitEnv,
  });
  const { stdout } = await execFileAsync("git", ["rev-parse", "HEAD"], {
    cwd: repoDir,
    env: gitEnv,
  });

  return { repoDir, commitSha: stdout.trim() };
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((d) => rm(d, { recursive: true, force: true }))
  );
});

describe("evidence-gate", () => {
  it("verifies real git commits and rejects invalid or injection SHAs", async () => {
    const { repoDir, commitSha } = await initGitRepoWithCommit();

    const ok = await verifyGitCommit({
      commitSha: commitSha.slice(0, 7),
      repoRoot: repoDir,
    });
    expect(ok.valid).toBe(true);
    if (ok.valid) {
      expect(ok.evidence.commitSha).toBe(commitSha);
      expect(ok.evidence.subject).toBe("feat(i18n): add auth messages");
      expect(ok.evidence.filesChanged).toBe(1);
    }

    const missing = await verifyGitCommit({
      commitSha: "deadbeef1234",
      repoRoot: repoDir,
    });
    expect(missing.valid).toBe(false);

    const injection = await verifyGitCommit({
      commitSha: "abc1234; echo pwned",
      repoRoot: repoDir,
    });
    expect(injection.valid).toBe(false);
  });

  it("rejects generic placeholder or failing test outputs and accepts concrete results", async () => {
    const placeholder = await verifyTestOutput({
      testOutput: {
        command: "pnpm test",
        exitCode: 0,
        summary: "tests passed",
      },
    });
    expect(placeholder.valid).toBe(false);

    const failing = await verifyTestOutput({
      testOutput: {
        command: "pnpm test",
        exitCode: 1,
        summary: "1 failed, 15 passed",
        failedCount: 1,
      },
    });
    expect(failing.valid).toBe(false);

    const passing = await verifyTestOutput({
      testOutput: {
        command: "pnpm test",
        exitCode: 0,
        summary: "16 passed (16)",
        passedCount: 16,
      },
    });
    expect(passing.valid).toBe(true);
  });

  it("enforces EvidenceGateError on missing requirements and formats Markdown evidence", async () => {
    const { repoDir, commitSha } = await initGitRepoWithCommit();

    await expect(
      assertTaskEvidenceValid({
        required: ["git_commit", "test_output"],
        evidence: { git_commit: { commitSha } },
        repoRoot: repoDir,
      })
    ).rejects.toThrow(EvidenceGateError);

    const result = await validateTaskEvidence({
      required: ["git_commit", "test_output"],
      evidence: {
        git_commit: { commitSha },
        test_output: {
          command: "pnpm test",
          exitCode: 0,
          summary: "22 passed (22)",
          passedCount: 22,
        },
      },
      repoRoot: repoDir,
    });

    expect(result.valid).toBe(true);
    if (result.valid) {
      const mdBlock = formatEvidenceMarkdown({
        agentId: "antigravity",
        resolvedModel: "google/gemini-2.5-flash",
        evidence: result.evidence,
      });
      expect(mdBlock).toContain("antigravity");
      expect(mdBlock).toContain(commitSha.slice(0, 7));
      expect(mdBlock).toContain("22 passed (22)");

      const updatedBody = upsertMarkdownSection(
        "## Objective\nTest.\n\n## Evidence (Auto-filled by Hivemark MCP on completion)\n",
        "Evidence",
        mdBlock,
        "replace"
      );
      expect(updatedBody).toContain("feat(i18n): add auth messages");
    }
  });
});
