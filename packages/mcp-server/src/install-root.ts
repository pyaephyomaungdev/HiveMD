import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

/** "hivemark" was the monorepo name before v0.3.0. */
const MONOREPO_PACKAGE_NAMES = ["hivemd", "hivemark"];

function isHivemdSourceCheckout(dir: string): boolean {
  if (!existsSync(path.join(dir, ".git"))) return false;
  if (!existsSync(path.join(dir, "scripts", "install-global.mjs"))) return false;
  try {
    const pkg = JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8")) as {
      name?: string;
    };
    return MONOREPO_PACKAGE_NAMES.includes(pkg.name ?? "");
  } catch {
    return false;
  }
}

/**
 * Returns the HiveMD source checkout this code is running from (e.g. a
 * `git clone` linked with `pnpm link:cli`), or null for an npm install.
 *
 * Self-update must use this, never the user's project directory: running
 * `git pull` / `pnpm install` in the project HiveMD is managing would modify
 * someone else's repository.
 */
export function resolveHivemdSourceCheckout(
  options: { fromDir?: string; fallbackDirs?: string[] } = {}
): string | null {
  let dir = path.resolve(options.fromDir ?? import.meta.dirname);
  for (let i = 0; i < 8; i += 1) {
    if (isHivemdSourceCheckout(dir)) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  // A global install packed from a checkout no longer lives inside it; accept
  // an explicitly given directory only if it is the HiveMD monorepo itself.
  for (const candidate of options.fallbackDirs ?? []) {
    const resolved = path.resolve(candidate);
    if (isHivemdSourceCheckout(resolved)) return resolved;
  }
  return null;
}
