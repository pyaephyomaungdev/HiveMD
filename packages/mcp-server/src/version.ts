import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

function readPackageVersion(pkgPath: string): string | null {
  if (!existsSync(pkgPath)) return null;
  try {
    const parsed = JSON.parse(readFileSync(pkgPath, "utf8")) as {
      version?: unknown;
    };
    if (typeof parsed.version === "string" && parsed.version.trim()) {
      return parsed.version.trim();
    }
  } catch {
    // Ignore malformed or unreadable package.json
  }
  return null;
}

/**
 * Resolves the running HiveMD package version from the bundled `package.json`
 * or the monorepo root `package.json` (single source of truth).
 */
export function resolveCurrentVersion(
  baseDir: string = import.meta.dirname
): string {
  const adjacentVersion = readPackageVersion(path.join(baseDir, "package.json"));
  if (adjacentVersion) {
    return adjacentVersion;
  }

  const envVersion = process.env.npm_package_version?.trim();
  if (envVersion && process.env.npm_package_name !== "@hivemark/mcp-server") {
    return envVersion;
  }

  const fallbackCandidates = [
    path.resolve(baseDir, "../../../package.json"),
    path.resolve(baseDir, "../package.json"),
    path.resolve(baseDir, "../../package.json"),
  ];

  for (const candidate of fallbackCandidates) {
    const version = readPackageVersion(candidate);
    if (version) {
      return version;
    }
  }

  return "0.1.0";
}
