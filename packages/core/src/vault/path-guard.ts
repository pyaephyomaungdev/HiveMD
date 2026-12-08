import { realpathSync } from "node:fs";
import { realpath } from "node:fs/promises";
import path from "node:path";
import type { NodeType } from "../types.js";

export class VaultPathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VaultPathError";
  }
}

async function resolveWithNearestExistingAncestor(
  targetPath: string
): Promise<string> {
  const unresolvedSegments: string[] = [];
  let current = path.resolve(targetPath);

  while (true) {
    try {
      const resolvedAncestor = await realpath(current);
      return unresolvedSegments.length === 0
        ? resolvedAncestor
        : path.join(resolvedAncestor, ...unresolvedSegments.reverse());
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      if (err.code !== "ENOENT") {
        throw error;
      }
      const parent = path.dirname(current);
      if (parent === current) {
        throw new VaultPathError(`Cannot resolve path ancestor: ${targetPath}`);
      }
      unresolvedSegments.push(path.basename(current));
      current = parent;
    }
  }
}

/**
 * Resolves `candidatePath` relative to `vaultRoot` and guarantees it stays inside
 * the canonical realpath of `vaultRoot`, blocking `..` traversal and symlinks escaping the vault.
 */
export async function assertWithinVault(
  vaultRoot: string,
  candidatePath: string
): Promise<string> {
  if (vaultRoot.includes("\0") || candidatePath.includes("\0")) {
    throw new VaultPathError("Null byte detected in vault path");
  }

  const resolvedRoot = await realpath(path.resolve(vaultRoot));
  const target = path.isAbsolute(candidatePath)
    ? candidatePath
    : path.resolve(resolvedRoot, candidatePath);

  const resolvedTarget = await resolveWithNearestExistingAncestor(target);
  const rootPrefix = resolvedRoot.endsWith(path.sep)
    ? resolvedRoot
    : `${resolvedRoot}${path.sep}`;

  if (resolvedTarget !== resolvedRoot && !resolvedTarget.startsWith(rootPrefix)) {
    throw new VaultPathError(
      `Path escapes vault root: "${candidatePath}" resolved outside "${resolvedRoot}"`
    );
  }

  return resolvedTarget;
}

/**
 * Returns a normalized POSIX relative path from `vaultRoot` to `absPath`.
 */
export function toVaultRelPath(vaultRoot: string, absPath: string): string {
  let resolvedRoot = path.resolve(vaultRoot);
  try {
    resolvedRoot = realpathSync(resolvedRoot);
  } catch {
    // Keep path.resolve fallback if vaultRoot does not exist yet
  }
  let resolvedAbs = path.resolve(absPath);
  try {
    resolvedAbs = realpathSync(resolvedAbs);
  } catch {
    // On unlink (deleted file), resolve parent dir so /var vs /private/var stays consistent
    try {
      resolvedAbs = path.join(
        realpathSync(path.dirname(resolvedAbs)),
        path.basename(resolvedAbs)
      );
    } catch {
      // Keep path.resolve fallback
    }
  }
  const rel = path.relative(resolvedRoot, resolvedAbs);
  return rel.split(path.sep).join("/");
}

/**
 * Infers the Hivemark node type from a vault-relative POSIX path.
 */
export function inferNodeType(relPath: string): Exclude<NodeType, "phantom"> {
  const normalized = relPath.replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();
  if (normalized.startsWith("tasks/")) return "task";
  if (normalized.startsWith("clusters/")) return "cluster";
  if (normalized.startsWith("logs/")) return "log";
  return "knowledge";
}
