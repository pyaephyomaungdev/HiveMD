import {
  EvidencePayloadSchema,
  GitEvidenceSchema,
  type EvidencePayload,
  type EvidenceRequirement,
} from "../types.js";
import { verifyGitCommit } from "./git-verifier.js";
import { verifyTestOutput } from "./test-verifier.js";

export interface EvidenceFailure {
  requirement: EvidenceRequirement | "payload";
  reason: string;
}

export class EvidenceGateError extends Error {
  readonly failures: EvidenceFailure[];

  constructor(failures: EvidenceFailure[]) {
    super(
      `Evidence Gate failed: ${failures
        .map((f) => `[${f.requirement}] ${f.reason}`)
        .join("; ")}`
    );
    this.name = "EvidenceGateError";
    this.failures = failures;
  }
}

export interface ValidateTaskEvidenceInput {
  required: readonly EvidenceRequirement[];
  evidence: unknown;
  repoRoot?: string;
  vaultRoot?: string;
  verifyGitRepo?: boolean;
  claimedAt?: Date | null;
  requireCommitAfterClaim?: boolean;
  testLogRelPath?: string;
  now?: Date;
}

export type ValidateTaskEvidenceResult =
  | { valid: true; evidence: EvidencePayload }
  | { valid: false; failures: EvidenceFailure[] };

export async function validateTaskEvidence(
  input: ValidateTaskEvidenceInput
): Promise<ValidateTaskEvidenceResult> {
  if (!input.evidence || typeof input.evidence !== "object") {
    return {
      valid: false,
      failures: [
        {
          requirement: "payload",
          reason: "Evidence payload must be a non-null object",
        },
      ],
    };
  }

  const raw = input.evidence as Record<string, unknown>;
  const failures: EvidenceFailure[] = [];
  const enriched: EvidencePayload = {
    ...(typeof raw.notes === "string" && raw.notes.trim().length > 0
      ? { notes: raw.notes.trim() }
      : {}),
    verifiedAt: (input.now ?? new Date()).toISOString(),
  };

  for (const req of input.required) {
    if (req === "git_commit") {
      const gitRaw = raw.git_commit;
      if (!gitRaw) {
        failures.push({
          requirement: "git_commit",
          reason: "Missing required git_commit evidence",
        });
        continue;
      }

      const parsedGit = GitEvidenceSchema.safeParse(gitRaw);
      if (!parsedGit.success) {
        failures.push({
          requirement: "git_commit",
          reason: parsedGit.error.issues
            .map((i) => `${i.path.join(".")}: ${i.message}`)
            .join("; "),
        });
        continue;
      }

      if (input.repoRoot && input.verifyGitRepo !== false) {
        const verified = await verifyGitCommit({
          commitSha: parsedGit.data.commitSha,
          repoRoot: input.repoRoot,
          claimedAt: input.claimedAt,
          requireCommitAfterClaim: input.requireCommitAfterClaim,
        });
        if (!verified.valid) {
          failures.push({ requirement: "git_commit", reason: verified.reason });
        } else {
          enriched.git_commit = verified.evidence;
        }
      } else {
        enriched.git_commit = parsedGit.data;
      }
    } else if (req === "test_output") {
      const testRaw = raw.test_output;
      if (!testRaw) {
        failures.push({
          requirement: "test_output",
          reason: "Missing required test_output evidence",
        });
        continue;
      }

      const verified = await verifyTestOutput({
        testOutput: testRaw,
        vaultRoot: input.vaultRoot,
        logRelPath: input.testLogRelPath,
      });
      if (!verified.valid) {
        failures.push({ requirement: "test_output", reason: verified.reason });
      } else {
        enriched.test_output = verified.evidence;
      }
    }
  }

  if (failures.length > 0) {
    return { valid: false, failures };
  }

  return {
    valid: true,
    evidence: EvidencePayloadSchema.parse(enriched),
  };
}

export async function assertTaskEvidenceValid(
  input: ValidateTaskEvidenceInput
): Promise<EvidencePayload> {
  const result = await validateTaskEvidence(input);
  if (!result.valid) {
    throw new EvidenceGateError(result.failures);
  }
  return result.evidence;
}

export function formatEvidenceMarkdown(input: {
  agentId: string;
  resolvedModel?: string | null;
  evidence: EvidencePayload;
}): string {
  const lines: string[] = [];
  const completedAt = input.evidence.verifiedAt ?? new Date().toISOString();
  const modelSuffix = input.resolvedModel ? ` (\`${input.resolvedModel}\`)` : "";

  lines.push(`- **Completed At:** ${completedAt}`);
  lines.push(`- **Agent:** ${input.agentId}${modelSuffix}`);

  if (input.evidence.git_commit) {
    const gc = input.evidence.git_commit;
    const shortSha = gc.commitSha.slice(0, 7);
    const subjectPart = gc.subject ? ` — \`${gc.subject}\`` : "";
    const filesPart =
      gc.filesChanged !== undefined ? ` (${gc.filesChanged} file(s))` : "";
    lines.push(`- **Git Commit:** \`${shortSha}\`${subjectPart}${filesPart}`);
  }

  if (input.evidence.test_output) {
    const to = input.evidence.test_output;
    lines.push(
      `- **Test Output:** \`${to.command}\` → ${to.summary} (exit ${to.exitCode})`
    );
  }

  if (input.evidence.notes) {
    lines.push(`- **Notes:** ${input.evidence.notes}`);
  }

  return lines.join("\n");
}
