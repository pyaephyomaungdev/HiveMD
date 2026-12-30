import path from "node:path";
import { withLegacyEnv } from "@hivemd/core";
import { z } from "zod";

export const AuthModeSchema = z.enum([
  "local",
  "token",
  "clerk",
  "cloudflare_access",
]);
export type AuthMode = z.infer<typeof AuthModeSchema>;

export const ApiConfigSchema = z.object({
  port: z.number().int().min(0).max(65535).default(4310),
  host: z.string().min(1).default("127.0.0.1"),
  vaultPath: z.string().min(1),
  /** Unset on servers without a checkout, such as the Docker image. */
  repoRoot: z.string().min(1).optional(),
  databaseUrl: z.string().optional(),
  workspaceSlug: z.string().min(1).default("local"),
  workspaceName: z.string().optional(),
  authMode: AuthModeSchema.default("local"),
  adminToken: z.string().optional(),
  clerkSecretKey: z.string().optional(),
  agentApiToken: z.string().optional(),
  cfAccessTeamDomain: z.string().optional(),
  cfAccessAud: z.string().optional(),
  allowUnauthenticatedRemote: z.boolean().default(false),
  corsOrigins: z
    .array(z.string())
    .default([
      "http://localhost:5173",
      "http://127.0.0.1:5173",
      "http://hivemd.localhost:5173",
      "http://localhost:4310",
      "http://127.0.0.1:4310",
      "http://hivemd.localhost:4310",
    ]),
  watchVault: z.boolean().default(true),
  skipRemoteModelSync: z.boolean().default(false),
});

export type ApiConfig = z.infer<typeof ApiConfigSchema>;

export function isLoopbackHost(host: string): boolean {
  const normalized = host.trim().toLowerCase();
  return (
    normalized === "127.0.0.1" ||
    normalized === "localhost" ||
    normalized === "::1" ||
    normalized === "[::1]" ||
    normalized.endsWith(".localhost")
  );
}

export function isRemoteDatabaseUrl(
  databaseUrl?: string,
  env: Record<string, string | undefined> = process.env
): boolean {
  const url = databaseUrl?.trim().toLowerCase() ?? "";
  if (
    url.startsWith("postgres://") ||
    url.startsWith("postgresql://") ||
    url.startsWith("d1://")
  ) {
    return true;
  }
  return Boolean(env.HIVEMD_CF_D1_DATABASE_ID?.trim());
}

export function validateApiSecurityConfig(
  config: ApiConfig,
  env: Record<string, string | undefined> = process.env
): void {
  const nonLoopback = !isLoopbackHost(config.host);
  const remoteDb = isRemoteDatabaseUrl(config.databaseUrl, env);

  if (
    config.authMode === "local" &&
    (nonLoopback || remoteDb) &&
    !config.allowUnauthenticatedRemote
  ) {
    throw new Error(
      `Security policy violation: AUTH_MODE=local is not permitted on non-loopback host ("${config.host}") or remote database. Set AUTH_MODE=token with a >=32-char HIVEMD_ADMIN_TOKEN, AUTH_MODE=clerk, or AUTH_MODE=cloudflare_access.`
    );
  }

  if (config.authMode === "token") {
    if (!config.adminToken || config.adminToken.trim().length < 32) {
      throw new Error(
        "Security policy violation: AUTH_MODE=token requires HIVEMD_ADMIN_TOKEN with at least 32 characters."
      );
    }
  }

  if (config.authMode === "clerk" && !config.clerkSecretKey?.trim()) {
    throw new Error(
      "Security policy violation: AUTH_MODE=clerk requires CLERK_SECRET_KEY."
    );
  }

  if (
    config.authMode === "cloudflare_access" &&
    (!config.cfAccessTeamDomain?.trim() || !config.cfAccessAud?.trim())
  ) {
    throw new Error(
      "Security policy violation: AUTH_MODE=cloudflare_access requires HIVEMD_CF_ACCESS_TEAM_DOMAIN and HIVEMD_CF_ACCESS_AUD."
    );
  }
}

function resolveDefaultVaultPath(): string {
  return path.resolve(process.cwd(), ".hivemd", "vault");
}

export function loadApiConfigFromEnv(
  rawEnv: Record<string, string | undefined> = process.env
): ApiConfig {
  const env = withLegacyEnv(rawEnv);
  const vaultPath = path.resolve(
    env.HIVEMD_VAULT_PATH ?? resolveDefaultVaultPath()
  );
  const repoRoot = env.HIVEMD_REPO_ROOT?.trim() ? path.resolve(env.HIVEMD_REPO_ROOT.trim()) : undefined;
  const portRaw =
    env.PORT ?? env.HIVEMD_API_PORT ?? env.HIVEMD_PORT ?? "4310";
  const parsedPort = Number.parseInt(portRaw, 10);

  const corsOrigins = env.HIVEMD_CORS_ORIGINS
    ? env.HIVEMD_CORS_ORIGINS.split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://hivemd.localhost:5173",
        "http://localhost:4310",
        "http://127.0.0.1:4310",
        "http://hivemd.localhost:4310",
      ];

  const rawAuthMode = env.AUTH_MODE?.trim();
  const authMode: AuthMode =
    rawAuthMode === "token" ||
    rawAuthMode === "clerk" ||
    rawAuthMode === "cloudflare_access" ||
    rawAuthMode === "local"
      ? rawAuthMode
      : env.HIVEMD_ADMIN_TOKEN?.trim()
        ? "token"
        : "local";

  const config = ApiConfigSchema.parse({
    port: Number.isFinite(parsedPort) ? parsedPort : 4310,
    host: env.HIVEMD_API_HOST ?? "127.0.0.1",
    vaultPath,
    repoRoot,
    databaseUrl: env.DATABASE_URL || undefined,
    workspaceSlug: env.HIVEMD_WORKSPACE_SLUG ?? "local",
    workspaceName: env.HIVEMD_WORKSPACE_NAME || undefined,
    authMode,
    adminToken: env.HIVEMD_ADMIN_TOKEN?.trim() || undefined,
    clerkSecretKey: env.CLERK_SECRET_KEY?.trim() || undefined,
    agentApiToken: env.HIVEMD_AGENT_API_TOKEN?.trim() || undefined,
    cfAccessTeamDomain: env.HIVEMD_CF_ACCESS_TEAM_DOMAIN?.trim() || undefined,
    cfAccessAud: env.HIVEMD_CF_ACCESS_AUD?.trim() || undefined,
    allowUnauthenticatedRemote:
      env.HIVEMD_ALLOW_UNAUTHENTICATED_REMOTE === "true",
    corsOrigins,
    watchVault: env.HIVEMD_WATCH_VAULT !== "false",
    skipRemoteModelSync: env.HIVEMD_SKIP_REMOTE_MODEL_SYNC === "true",
  });

  validateApiSecurityConfig(config, env);
  return config;
}
