import { withLegacyEnv } from "@hivemd/core";

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  all<T = Record<string, unknown>>(): Promise<{
    results?: T[];
    meta?: { changes?: number };
  }>;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  run(): Promise<{
    success?: boolean;
    meta?: { changes?: number };
  }>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
  batch<T = unknown>(
    statements: D1PreparedStatementLike[]
  ): Promise<Array<{ results?: T[]; meta?: { changes?: number } }>>;
}

export interface D1Executor {
  query<T = Record<string, unknown>>(
    sql: string,
    params?: unknown[]
  ): Promise<T[]>;
  execute(sql: string, params?: unknown[]): Promise<{ changes: number }>;
  batch(
    statements: Array<{ sql: string; params?: unknown[] }>
  ): Promise<void>;
}

const CF_ID_REGEX = /^[a-f0-9-]{16,64}$/i;

export interface D1RestConnectionConfig {
  accountId: string;
  databaseId: string;
  apiToken: string;
  apiBaseUrl?: string;
}

export function validateCloudflareResourceId(
  value: string,
  label: "accountId" | "databaseId"
): string {
  const trimmed = value.trim();
  if (!CF_ID_REGEX.test(trimmed)) {
    throw new Error(
      `Invalid Cloudflare ${label}: expected 16-64 hex/UUID characters`
    );
  }
  return trimmed;
}

export function parseD1ConnectionConfig(
  databaseUrl?: string,
  rawEnv: Record<string, string | undefined> = process.env
): D1RestConnectionConfig | null {
  const env = withLegacyEnv(rawEnv);
  const url = databaseUrl?.trim();
  const envAccountId = env.HIVEMD_CF_ACCOUNT_ID?.trim();
  const envDatabaseId = env.HIVEMD_CF_D1_DATABASE_ID?.trim();
  const envToken = env.HIVEMD_CF_API_TOKEN?.trim();

  if (url && url.startsWith("d1://")) {
    const parsed = new URL(url);
    const accountId = validateCloudflareResourceId(
      decodeURIComponent(parsed.username || parsed.hostname || envAccountId || ""),
      "accountId"
    );
    const databaseIdRaw = parsed.username
      ? parsed.hostname || parsed.pathname.replace(/^\/+/, "")
      : parsed.pathname.replace(/^\/+/, "") || envDatabaseId || "";
    const databaseId = validateCloudflareResourceId(
      decodeURIComponent(databaseIdRaw),
      "databaseId"
    );
    const apiToken = decodeURIComponent(parsed.password || envToken || "");
    if (!apiToken) {
      throw new Error(
        "Missing Cloudflare API token for d1:// connection (provide password in d1://account:token@database or set HIVEMD_CF_API_TOKEN)"
      );
    }
    return { accountId, databaseId, apiToken };
  }

  if (envAccountId && envDatabaseId && envToken) {
    return {
      accountId: validateCloudflareResourceId(envAccountId, "accountId"),
      databaseId: validateCloudflareResourceId(envDatabaseId, "databaseId"),
      apiToken: envToken,
    };
  }

  return null;
}

export class WorkerD1BindingExecutor implements D1Executor {
  constructor(private readonly db: D1DatabaseLike) {}

  async query<T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = []
  ): Promise<T[]> {
    const stmt =
      params.length > 0
        ? this.db.prepare(sql).bind(...params)
        : this.db.prepare(sql);
    const result = await stmt.all<T>();
    return result.results ?? [];
  }

  async execute(
    sql: string,
    params: unknown[] = []
  ): Promise<{ changes: number }> {
    const stmt =
      params.length > 0
        ? this.db.prepare(sql).bind(...params)
        : this.db.prepare(sql);
    const result = await stmt.run();
    return { changes: Number(result.meta?.changes ?? 0) };
  }

  async batch(
    statements: Array<{ sql: string; params?: unknown[] }>
  ): Promise<void> {
    if (statements.length === 0) return;
    const prepared = statements.map((item) =>
      item.params && item.params.length > 0
        ? this.db.prepare(item.sql).bind(...item.params)
        : this.db.prepare(item.sql)
    );
    await this.db.batch(prepared);
  }
}

interface CloudflareD1ApiResponse<T> {
  success?: boolean;
  errors?: Array<{ code?: number; message?: string }>;
  result?: Array<{
    success?: boolean;
    results?: T[];
    meta?: { changes?: number };
  }>;
}

export class HttpD1RestExecutor implements D1Executor {
  private readonly endpointUrl: string;
  private readonly apiToken: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: {
    accountId: string;
    databaseId: string;
    apiToken: string;
    apiBaseUrl?: string;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
  }) {
    const accountId = validateCloudflareResourceId(
      options.accountId,
      "accountId"
    );
    const databaseId = validateCloudflareResourceId(
      options.databaseId,
      "databaseId"
    );
    const base = (
      options.apiBaseUrl ?? "https://api.cloudflare.com/client/v4"
    ).replace(/\/+$/, "");
    this.endpointUrl = `${base}/accounts/${encodeURIComponent(accountId)}/d1/database/${encodeURIComponent(databaseId)}/query`;
    this.apiToken = options.apiToken;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 10_000;
  }

  private async runRaw<T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
    allowRetry = false
  ): Promise<{ results: T[]; changes: number }> {
    const maxAttempts = allowRetry ? 2 : 1;
    let lastError: unknown;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const res = await this.fetchImpl(this.endpointUrl, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${this.apiToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ sql, params }),
          signal: controller.signal,
        });

        if (
          allowRetry &&
          attempt < maxAttempts &&
          (res.status === 502 || res.status === 503 || res.status === 504)
        ) {
          continue;
        }

        const payload = (await res.json()) as CloudflareD1ApiResponse<T>;
        if (!res.ok || payload.success === false) {
          const msg =
            payload.errors?.map((e) => e.message).filter(Boolean).join("; ") ||
            `HTTP ${res.status}`;
          throw new Error(`Cloudflare D1 query failed: ${msg}`);
        }

        const first = payload.result?.[0];
        return {
          results: first?.results ?? [],
          changes: Number(first?.meta?.changes ?? 0),
        };
      } catch (err) {
        lastError = err;
        if (!allowRetry || attempt >= maxAttempts) {
          throw err;
        }
      } finally {
        clearTimeout(timer);
      }
    }

    throw lastError instanceof Error ? lastError : new Error("D1 query failed");
  }

  async query<T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = []
  ): Promise<T[]> {
    const isReadOnly = /^\s*SELECT\b/i.test(sql);
    const res = await this.runRaw<T>(sql, params, isReadOnly);
    return res.results;
  }

  async execute(
    sql: string,
    params: unknown[] = []
  ): Promise<{ changes: number }> {
    const res = await this.runRaw(sql, params, false);
    return { changes: res.changes };
  }

  async batch(
    statements: Array<{ sql: string; params?: unknown[] }>
  ): Promise<void> {
    for (const stmt of statements) {
      await this.execute(stmt.sql, stmt.params ?? []);
    }
  }
}
