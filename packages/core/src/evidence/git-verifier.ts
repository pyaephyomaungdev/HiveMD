import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { GitEvidence } from "../types.js";

const execFileAsync = promisify(execFile);

export const COMMIT_SHA_REGEX = /^[0-9a-f]{7,40}$/i;

export type GitVerificationResult =
  | { valid: true; evidence: GitEvidence }
  | { valid: false; reason: string };

export interface VerifyGitCommitInput {
  commitSha: string;
  repoRoot: string;
  claimedAt?: Date | null;
  requireCommitAfterClaim?: boolean;
}

export async function verifyGitCommit(
  input: VerifyGitCommitInput
): Promise<GitVerificationResult> {
  const sha = input.commitSha.trim();
  if (!COMMIT_SHA_REGEX.test(sha)) {
    return {
      valid: false,
      reason: `Invalid git commit SHA format: "${input.commitSha}"`,
    };
  }

  try {
    await execFileAsync(
      "git",
      ["rev-parse", "--verify", `${sha}^{commit}`],
      { cwd: input.repoRoot, timeout: 5000 }
    );
  } catch {
    return {
      valid: false,
      reason: `Git commit "${sha}" was not found in repository "${input.repoRoot}"`,
    };
  }

  let showOut: string;
  try {
    const res = await execFileAsync(
      "git",
      ["show", "-s", "--format=%H%x1f%an%x1f%aI%x1f%s", sha],
      { cwd: input.repoRoot, timeout: 5000 }
    );
    showOut = res.stdout.trim();
  } catch (error) {
    return {
      valid: false,
      reason: `Failed to inspect commit "${sha}": ${
        error instanceof Error ? error.message : String(error)
      }`,
    };
  }

  const [fullSha, author, timestamp, ...subjectParts] = showOut.split("\x1f");
  const subject = subjectParts.join("\x1f").trim();

  if (!fullSha) {
    return {
      valid: false,
      reason: `Unable to read metadata for commit "${sha}"`,
    };
  }

  if (input.requireCommitAfterClaim && input.claimedAt && timestamp) {
    const commitMs = Date.parse(timestamp);
    if (
      Number.isFinite(commitMs) &&
      commitMs < input.claimedAt.getTime() - 60_000
    ) {
      return {
        valid: false,
        reason: `Commit "${sha}" (${timestamp}) predates task claim time (${input.claimedAt.toISOString()})`,
      };
    }
  }

  let filesChanged = 0;
  try {
    const diffRes = await execFileAsync(
      "git",
      ["diff-tree", "--no-commit-id", "--name-only", "-r", "--root", fullSha],
      { cwd: input.repoRoot, timeout: 5000 }
    );
    const lines = diffRes.stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    filesChanged = lines.length;
  } catch (err) {
    return {
      valid: false,
      reason: `Failed to inspect changed files for commit "${sha}": ${
        err instanceof Error ? err.message : String(err)
      }`,
    };
  }

  return {
    valid: true,
    evidence: {
      commitSha: fullSha,
      ...(author ? { author } : {}),
      ...(timestamp ? { timestamp } : {}),
      ...(subject ? { subject } : {}),
      filesChanged,
    },
  };
}

/** Repo-relative paths changed by a commit (empty when it cannot be read). */
export async function listCommitFiles(input: {
  repoRoot: string;
  commitSha: string;
}): Promise<string[]> {
  const sha = input.commitSha.trim();
  if (!COMMIT_SHA_REGEX.test(sha)) return [];
  try {
    const res = await execFileAsync(
      "git",
      ["diff-tree", "--no-commit-id", "--name-only", "-r", "--root", sha],
      { cwd: input.repoRoot, timeout: 5000, maxBuffer: 4 * 1024 * 1024 }
    );
    return res.stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}
