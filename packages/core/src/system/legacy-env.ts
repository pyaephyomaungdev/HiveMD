const LEGACY_PREFIX = "HIVEMARK_";
const CURRENT_PREFIX = "HIVEMD_";

/**
 * HiveMD was called Hivemark before v0.3.0. Deployments may still set
 * `HIVEMARK_*` variables, so each one is copied to its `HIVEMD_*` name unless
 * that name is already set. Mutates `env` and returns the legacy names used.
 */
export function applyLegacyEnv(env: Record<string, unknown>): string[] {
  const used: string[] = [];
  for (const legacyName of Object.keys(env)) {
    if (!legacyName.startsWith(LEGACY_PREFIX)) continue;
    const name = CURRENT_PREFIX + legacyName.slice(LEGACY_PREFIX.length);
    if (env[name] !== undefined || env[legacyName] === undefined) continue;
    env[name] = env[legacyName];
    used.push(legacyName);
  }
  return used;
}

/** Same mapping on a copy, for callers that must not change their input. */
export function withLegacyEnv<T extends object>(env: T): T {
  const copy = { ...env };
  applyLegacyEnv(copy as Record<string, unknown>);
  return copy;
}

/** Applies the mapping to `process.env` and warns once on stderr. */
export function applyLegacyProcessEnv(): void {
  const used = applyLegacyEnv(process.env);
  if (used.length > 0) {
    // stderr, because stdout carries the MCP stdio protocol.
    console.error(
      `[hivemd] Deprecated environment variables: ${used.join(", ")}. Rename HIVEMARK_* to HIVEMD_*.`
    );
  }
}
