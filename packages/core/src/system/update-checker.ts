export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  releaseUrl: string | null;
  checkedAt: string;
  source: "npm" | "github" | "offline";
  updateCommand: string;
}

export interface CheckForUpdatesOptions {
  currentVersion: string;
  packageName?: string;
  githubRepo?: string;
  timeoutMs?: number;
  cacheTtlMs?: number;
  forceRefresh?: boolean;
  fetchImpl?: typeof fetch;
  now?: Date;
}

const DEFAULT_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const DEFAULT_TIMEOUT_MS = 5_000;
const GITHUB_REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const NPM_PKG_PATTERN = /^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;

interface CachedEntry {
  expiresAtMs: number;
  result: UpdateCheckResult;
}

const updateCache = new Map<string, CachedEntry>();

export function clearUpdateCheckCache(): void {
  updateCache.clear();
}

function parseSemverTuple(raw: string): [number, number, number] | null {
  const clean = raw.trim().replace(/^v/i, "").split("-")[0]?.split("+")[0] ?? "";
  const parts = clean.split(".");
  if (parts.length !== 3) return null;
  const nums = parts.map((p) => Number.parseInt(p, 10));
  if (nums.some((n) => !Number.isInteger(n) || n < 0)) return null;
  return [nums[0]!, nums[1]!, nums[2]!];
}

/**
 * Returns >0 if `latest` is newer than `current`, 0 if equal, <0 if older.
 */
export function compareSemver(current: string, latest: string): number {
  const cur = parseSemverTuple(current);
  const lat = parseSemverTuple(latest);
  if (!cur || !lat) return 0;
  for (let i = 0; i < 3; i += 1) {
    if (lat[i]! !== cur[i]!) {
      return lat[i]! - cur[i]!;
    }
  }
  return 0;
}

async function fetchJsonWithTimeout(
  url: string,
  fetchImpl: typeof fetch,
  timeoutMs: number
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "User-Agent": "hivemd-update-checker",
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as unknown;
  } finally {
    clearTimeout(timer);
  }
}

export async function checkForUpdates(
  options: CheckForUpdatesOptions
): Promise<UpdateCheckResult> {
  const currentVersion = options.currentVersion.trim().replace(/^v/i, "") || "0.0.0";
  const packageName = options.packageName?.trim() || "hivemd";
  const githubRepo = options.githubRepo?.trim() || "";
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const cacheTtlMs = options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? new Date();
  const cacheKey = `${currentVersion}|${packageName}|${githubRepo}`;

  if (!options.forceRefresh) {
    const cached = updateCache.get(cacheKey);
    if (cached && cached.expiresAtMs > now.getTime()) {
      return cached.result;
    }
  }

  let latestVersion: string | null = null;
  let releaseUrl: string | null = null;
  let source: "npm" | "github" | "offline" = "offline";

  if (NPM_PKG_PATTERN.test(packageName)) {
    try {
      const npmUrl = `https://registry.npmjs.org/${encodeURIComponent(packageName)}/latest`;
      const payload = (await fetchJsonWithTimeout(
        npmUrl,
        fetchImpl,
        timeoutMs
      )) as { version?: unknown };
      if (typeof payload?.version === "string" && parseSemverTuple(payload.version)) {
        latestVersion = payload.version.trim().replace(/^v/i, "");
        releaseUrl = `https://www.npmjs.com/package/${packageName}/v/${latestVersion}`;
        source = "npm";
      }
    } catch {
      // Fall back to GitHub Releases if configured
    }
  }

  if (!latestVersion && githubRepo && GITHUB_REPO_PATTERN.test(githubRepo)) {
    try {
      const ghUrl = `https://api.github.com/repos/${githubRepo}/releases/latest`;
      const payload = (await fetchJsonWithTimeout(
        ghUrl,
        fetchImpl,
        timeoutMs
      )) as { tag_name?: unknown; html_url?: unknown };
      if (
        typeof payload?.tag_name === "string" &&
        parseSemverTuple(payload.tag_name)
      ) {
        latestVersion = payload.tag_name.trim().replace(/^v/i, "");
        releaseUrl =
          typeof payload.html_url === "string"
            ? payload.html_url
            : `https://github.com/${githubRepo}/releases/latest`;
        source = "github";
      }
    } catch {
      // Offline or unreachable; return clean offline result
    }
  }

  const updateAvailable =
    latestVersion !== null && compareSemver(currentVersion, latestVersion) > 0;

  const result: UpdateCheckResult = {
    currentVersion,
    latestVersion,
    updateAvailable,
    releaseUrl,
    checkedAt: now.toISOString(),
    source,
    updateCommand: "npm install -g hivemd@latest",
  };

  updateCache.set(cacheKey, {
    expiresAtMs: now.getTime() + cacheTtlMs,
    result,
  });

  return result;
}
