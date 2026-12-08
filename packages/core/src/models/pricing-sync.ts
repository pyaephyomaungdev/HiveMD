import { readFile } from "node:fs/promises";
import type { TaskComplexity } from "../types.js";
import { assertWithinVault } from "../vault/path-guard.js";
import { writeVaultFileAtomic } from "../vault/markdown-codec.js";
import { BUNDLED_MODEL_CATALOG } from "./bundled-catalog.js";
import {
  ModelCacheFileSchema,
  type CatalogModelEntry,
  type ModelCacheSource,
  type ModelProvider,
  type TierThresholds,
} from "./catalog-types.js";

export const OPENROUTER_MODELS_URL = "https://openrouter.ai/api/v1/models";
export const LITELLM_PRICING_URL =
  "https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json";

const ALLOWED_CATALOG_URLS = new Set<string>([
  OPENROUTER_MODELS_URL,
  LITELLM_PRICING_URL,
]);

export const DEFAULT_TIER_THRESHOLDS: TierThresholds = {
  lowMaxInputPerM: 1.0,
  mediumMaxInputPerM: 5.0,
};

const DEFAULT_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const DEFAULT_FETCH_TIMEOUT_MS = 8000;
const DEFAULT_MAX_BYTES = 15 * 1024 * 1024;

export function classifyModelTier(
  inputPricePerM: number,
  thresholds: TierThresholds = DEFAULT_TIER_THRESHOLDS
): TaskComplexity {
  if (inputPricePerM < thresholds.lowMaxInputPerM) return "low";
  if (inputPricePerM <= thresholds.mediumMaxInputPerM) return "medium";
  return "high";
}

export function inferModelProvider(modelId: string): ModelProvider {
  const lower = modelId.trim().toLowerCase();
  if (lower.startsWith("google/") || lower.includes("gemini")) return "google";
  if (lower.startsWith("anthropic/") || lower.includes("claude")) {
    return "anthropic";
  }
  if (
    lower.startsWith("x-ai/") ||
    lower.startsWith("xai/") ||
    lower.includes("grok")
  ) {
    return "xai";
  }
  if (
    lower.startsWith("z-ai/") ||
    lower.startsWith("zai/") ||
    lower.startsWith("zhipu/") ||
    lower.includes("glm")
  ) {
    return "zai";
  }
  if (
    lower.startsWith("openai/") ||
    lower.startsWith("gpt-") ||
    /^o[134](-|$)/.test(lower)
  ) {
    return "openai";
  }
  if (lower.startsWith("deepseek/") || lower.includes("deepseek")) {
    return "deepseek";
  }
  return "other";
}

export function parseOpenRouterCatalog(
  payload: unknown,
  thresholds: TierThresholds = DEFAULT_TIER_THRESHOLDS
): CatalogModelEntry[] {
  if (!payload || typeof payload !== "object") return [];
  const data = (payload as { data?: unknown }).data;
  if (!Array.isArray(data)) return [];

  const entries: CatalogModelEntry[] = [];
  for (const raw of data) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const modelId = typeof item.id === "string" ? item.id.trim() : "";
    if (!modelId) continue;

    const pricing = item.pricing as Record<string, unknown> | undefined;
    if (!pricing) continue;

    const promptPrice = Number(pricing.prompt);
    const completionPrice = Number(pricing.completion);
    if (
      !Number.isFinite(promptPrice) ||
      !Number.isFinite(completionPrice) ||
      promptPrice < 0 ||
      completionPrice < 0
    ) {
      continue;
    }

    const inputPricePerM = Number((promptPrice * 1_000_000).toFixed(4));
    const outputPricePerM = Number((completionPrice * 1_000_000).toFixed(4));
    const contextLen =
      typeof item.context_length === "number" &&
      Number.isInteger(item.context_length) &&
      item.context_length > 0
        ? item.context_length
        : 128000;

    const displayName =
      typeof item.name === "string" && item.name.trim().length > 0
        ? item.name.trim()
        : modelId;

    entries.push({
      modelId,
      provider: inferModelProvider(modelId),
      displayName,
      inputPricePerM,
      outputPricePerM,
      tier: classifyModelTier(inputPricePerM, thresholds),
      contextWindow: contextLen,
      capabilities: {},
    });
  }

  return entries;
}

export function parseLiteLlmCatalog(
  payload: unknown,
  thresholds: TierThresholds = DEFAULT_TIER_THRESHOLDS
): CatalogModelEntry[] {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return [];
  }

  const entries: CatalogModelEntry[] = [];
  for (const [modelId, raw] of Object.entries(payload)) {
    if (modelId === "sample_spec" || !raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;

    const mode = typeof item.mode === "string" ? item.mode : "chat";
    if (mode !== "chat" && mode !== "completion" && mode !== "responses") {
      continue;
    }

    const inputCost = Number(item.input_cost_per_token);
    const outputCost = Number(item.output_cost_per_token ?? 0);
    if (
      !Number.isFinite(inputCost) ||
      !Number.isFinite(outputCost) ||
      inputCost < 0 ||
      outputCost < 0
    ) {
      continue;
    }

    const inputPricePerM = Number((inputCost * 1_000_000).toFixed(4));
    const outputPricePerM = Number((outputCost * 1_000_000).toFixed(4));
    const maxInput = Number(item.max_input_tokens ?? item.max_tokens ?? 128000);
    const contextWindow =
      Number.isInteger(maxInput) && maxInput > 0 ? maxInput : 128000;

    entries.push({
      modelId,
      provider: inferModelProvider(modelId),
      displayName: modelId,
      inputPricePerM,
      outputPricePerM,
      tier: classifyModelTier(inputPricePerM, thresholds),
      contextWindow,
      capabilities: {
        ...(item.supports_vision === true ? { vision: true } : {}),
        ...(item.supports_reasoning === true ? { reasoning: true } : {}),
      },
    });
  }

  return entries;
}

export type FetchLike = typeof fetch;

async function fetchJsonWithGuard(
  url: string,
  options: {
    fetchImpl: FetchLike;
    timeoutMs: number;
    maxBytes: number;
  }
): Promise<unknown> {
  if (!ALLOWED_CATALOG_URLS.has(url)) {
    throw new Error(`Disallowed model catalog URL: ${url}`);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs);

  try {
    const response = await options.fetchImpl(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status} from ${url}`);
    }

    const contentLengthHeader = response.headers.get("content-length");
    if (contentLengthHeader) {
      const declaredBytes = Number.parseInt(contentLengthHeader, 10);
      if (Number.isFinite(declaredBytes) && declaredBytes > options.maxBytes) {
        throw new Error(`Response exceeds max bytes (${options.maxBytes})`);
      }
    }

    const text = await response.text();
    if (Buffer.byteLength(text, "utf8") > options.maxBytes) {
      throw new Error(`Response body exceeds max bytes (${options.maxBytes})`);
    }

    return JSON.parse(text) as unknown;
  } finally {
    clearTimeout(timer);
  }
}

export interface SyncModelCatalogOptions {
  vaultRoot?: string;
  thresholds?: TierThresholds;
  ttlMs?: number;
  forceRefresh?: boolean;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  maxBytes?: number;
  now?: Date;
}

export interface SyncModelCatalogResult {
  source: ModelCacheSource;
  syncedAt: string;
  expiresAt: string;
  models: CatalogModelEntry[];
  fromCache: boolean;
}

export async function syncModelCatalog(
  options: SyncModelCatalogOptions = {}
): Promise<SyncModelCatalogResult> {
  const thresholds = options.thresholds ?? DEFAULT_TIER_THRESHOLDS;
  const ttlMs = options.ttlMs ?? DEFAULT_CACHE_TTL_MS;
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const now = options.now ?? new Date();

  if (options.vaultRoot && !options.forceRefresh) {
    try {
      const cachePath = await assertWithinVault(
        options.vaultRoot,
        ".hivemark/model-cache.json"
      );
      const rawCache = await readFile(cachePath, "utf8");
      const parsed = ModelCacheFileSchema.safeParse(JSON.parse(rawCache));
      if (parsed.success) {
        const expiresMs = Date.parse(parsed.data.expiresAt);
        if (Number.isFinite(expiresMs) && expiresMs > now.getTime()) {
          return {
            source: parsed.data.source,
            syncedAt: parsed.data.syncedAt,
            expiresAt: parsed.data.expiresAt,
            models: parsed.data.models.map((m) => ({
              ...m,
              tier: classifyModelTier(m.inputPricePerM, thresholds),
            })),
            fromCache: true,
          };
        }
      }
    } catch {
      // Cache miss or unreadable cache proceeds to remote sync
    }
  }

  let source: ModelCacheSource = "bundled";
  let models: CatalogModelEntry[] = [];

  try {
    const openRouterRaw = await fetchJsonWithGuard(OPENROUTER_MODELS_URL, {
      fetchImpl,
      timeoutMs,
      maxBytes,
    });
    const parsedOr = parseOpenRouterCatalog(openRouterRaw, thresholds);
    if (parsedOr.length > 0) {
      source = "openrouter";
      models = parsedOr;
    }
  } catch {
    // Fall back to LiteLLM
  }

  if (models.length === 0) {
    try {
      const litellmRaw = await fetchJsonWithGuard(LITELLM_PRICING_URL, {
        fetchImpl,
        timeoutMs,
        maxBytes,
      });
      const parsedLl = parseLiteLlmCatalog(litellmRaw, thresholds);
      if (parsedLl.length > 0) {
        source = "litellm";
        models = parsedLl;
      }
    } catch {
      // Fall back to bundled offline catalog
    }
  }

  if (models.length === 0) {
    source = "bundled";
    models = BUNDLED_MODEL_CATALOG.map((m) => ({
      ...m,
      tier: classifyModelTier(m.inputPricePerM, thresholds),
    }));
  }

  const syncedAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + ttlMs).toISOString();

  if (options.vaultRoot) {
    const cachePayload = {
      version: 1 as const,
      source,
      syncedAt,
      expiresAt,
      models,
    };
    await writeVaultFileAtomic(
      options.vaultRoot,
      ".hivemark/model-cache.json",
      `${JSON.stringify(cachePayload, null, 2)}\n`
    );
  }

  return {
    source,
    syncedAt,
    expiresAt,
    models,
    fromCache: false,
  };
}
