import { stat } from "node:fs/promises";
import { TestEvidenceSchema, type TestEvidence } from "../types.js";
import { assertWithinVault } from "../vault/path-guard.js";

const GENERIC_PLACEHOLDERS = new Set([
  "ok",
  "pass",
  "passed",
  "tests passed",
  "all passed",
  "all tests passed",
  "done",
  "lgtm",
  "success",
]);

const CONCRETE_RESULT_PATTERN =
  /\b\d+\s*(passed|passing|tests?|specs?|assertions?|suites?|ok)\b|\b\d+\/\d+\b/i;

export type TestVerificationResult =
  | { valid: true; evidence: TestEvidence }
  | { valid: false; reason: string };

export interface VerifyTestOutputInput {
  testOutput: unknown;
  vaultRoot?: string;
  logRelPath?: string;
}

export async function verifyTestOutput(
  input: VerifyTestOutputInput
): Promise<TestVerificationResult> {
  const parsed = TestEvidenceSchema.safeParse(input.testOutput);
  if (!parsed.success) {
    return {
      valid: false,
      reason: `Invalid test_output payload: ${parsed.error.issues
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; ")}`,
    };
  }

  const ev = parsed.data;
  if (ev.exitCode !== 0) {
    return {
      valid: false,
      reason: `Test command "${ev.command}" exited with non-zero code ${ev.exitCode}`,
    };
  }

  if (ev.failedCount !== undefined && ev.failedCount > 0) {
    return {
      valid: false,
      reason: `Test output reported ${ev.failedCount} failed test(s)`,
    };
  }

  const normalizedSummary = ev.summary.trim().toLowerCase();
  const hasNumericCount =
    (ev.passedCount !== undefined && ev.passedCount > 0) ||
    CONCRETE_RESULT_PATTERN.test(ev.summary);

  if (
    !hasNumericCount &&
    (normalizedSummary.length < 6 || GENERIC_PLACEHOLDERS.has(normalizedSummary))
  ) {
    return {
      valid: false,
      reason: `Test summary "${ev.summary}" is too generic; include concrete test counts (e.g., "16 passed (16)")`,
    };
  }

  if (input.logRelPath && input.vaultRoot) {
    try {
      const logPath = await assertWithinVault(input.vaultRoot, input.logRelPath);
      const info = await stat(logPath);
      if (!info.isFile() || info.size === 0) {
        return {
          valid: false,
          reason: `Test log file "${input.logRelPath}" is empty or not a regular file`,
        };
      }
    } catch (error) {
      return {
        valid: false,
        reason: `Test log verification failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      };
    }
  }

  return {
    valid: true,
    evidence: ev,
  };
}
