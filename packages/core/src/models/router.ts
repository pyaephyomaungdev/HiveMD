import type { TaskComplexity } from "../types.js";
import { BUNDLED_MODEL_CATALOG } from "./bundled-catalog.js";
import type { CatalogModelEntry, ModelProvider } from "./catalog-types.js";
import { inferModelProvider } from "./pricing-sync.js";

const TIER_RANK: Record<TaskComplexity, number> = {
  low: 1,
  medium: 2,
  high: 3,
};

export function findModelInCatalog(
  modelId: string,
  catalog: readonly CatalogModelEntry[] = BUNDLED_MODEL_CATALOG
): CatalogModelEntry | null {
  const needle = modelId.trim().toLowerCase();
  if (!needle) return null;

  const exact = catalog.find((m) => m.modelId.toLowerCase() === needle);
  if (exact) return exact;

  const bySuffix = catalog.find((m) => {
    const parts = m.modelId.toLowerCase().split("/");
    const suffix = parts[parts.length - 1] ?? "";
    return suffix === needle;
  });
  if (bySuffix) return bySuffix;

  const byPrefix = catalog.find((m) => {
    const lower = m.modelId.toLowerCase();
    const parts = lower.split("/");
    const suffix = parts[parts.length - 1] ?? lower;
    return suffix.startsWith(needle) || lower.startsWith(needle);
  });
  return byPrefix ?? null;
}

export function resolveAllowedComplexitiesForModel(
  currentModel: string,
  catalog: readonly CatalogModelEntry[] = BUNDLED_MODEL_CATALOG
): TaskComplexity[] {
  if (currentModel.trim().toLowerCase() === "auto") {
    return ["high", "medium", "low"];
  }
  const entry = findModelInCatalog(currentModel, catalog);
  const tier: TaskComplexity = entry?.tier ?? "medium";
  if (tier === "high") return ["high", "medium", "low"];
  if (tier === "medium") return ["medium", "low"];
  return ["low"];
}

export interface ResolveModelForTaskInput {
  currentModel: string;
  agentProvider?: ModelProvider;
  taskComplexity: TaskComplexity;
  preferredModel?: string | null;
  catalog?: readonly CatalogModelEntry[];
}

export interface ResolveModelForTaskResult {
  resolvedModel: string;
  provider: ModelProvider;
  tier: TaskComplexity;
  compatible: boolean;
  matchType:
    | "exact_preferred"
    | "cross_provider_equivalent"
    | "current_model"
    | "auto_selected"
    | "upgrade_required";
  reason: string;
}

function pickBestModelForProviderTier(
  provider: ModelProvider,
  tier: TaskComplexity,
  catalog: readonly CatalogModelEntry[],
  targetPricePerM?: number
): CatalogModelEntry | null {
  const candidates = catalog.filter(
    (m) => m.provider === provider && m.tier === tier
  );
  if (candidates.length === 0) return null;

  return [...candidates].sort((a, b) => {
    if (targetPricePerM !== undefined) {
      const diffA = Math.abs(a.inputPricePerM - targetPricePerM);
      const diffB = Math.abs(b.inputPricePerM - targetPricePerM);
      if (diffA !== diffB) return diffA - diffB;
    }
    return a.inputPricePerM - b.inputPricePerM;
  })[0]!;
}

export function resolveModelForTask(
  input: ResolveModelForTaskInput
): ResolveModelForTaskResult {
  const catalog = input.catalog ?? BUNDLED_MODEL_CATALOG;
  const preferredRaw = input.preferredModel?.trim();

  if (input.currentModel.trim().toLowerCase() === "auto") {
    if (preferredRaw) {
      const preferredEntry = findModelInCatalog(preferredRaw, catalog);
      const resolvedModel = preferredEntry?.modelId ?? preferredRaw;
      const provider =
        input.agentProvider ??
        preferredEntry?.provider ??
        inferModelProvider(resolvedModel);
      return {
        resolvedModel,
        provider,
        tier: preferredEntry?.tier ?? input.taskComplexity,
        compatible: true,
        matchType: "exact_preferred",
        reason: `Auto-selected preferred model "${resolvedModel}" for "${input.taskComplexity}" task.`,
      };
    }

    const bestForTier =
      (input.agentProvider
        ? pickBestModelForProviderTier(
            input.agentProvider,
            input.taskComplexity,
            catalog
          )
        : null) ??
      [...catalog]
        .filter((m) => m.tier === input.taskComplexity)
        .sort((a, b) => a.inputPricePerM - b.inputPricePerM)[0] ??
      catalog[0];

    const resolvedModel = bestForTier?.modelId ?? "google/gemini-2.5-flash";
    return {
      resolvedModel,
      provider: input.agentProvider ?? bestForTier?.provider ?? "google",
      tier: bestForTier?.tier ?? input.taskComplexity,
      compatible: true,
      matchType: "auto_selected",
      reason: `Auto-selected "${resolvedModel}" (${input.taskComplexity} tier) for task complexity "${input.taskComplexity}".`,
    };
  }

  const currentEntry = findModelInCatalog(input.currentModel, catalog);
  const provider =
    input.agentProvider ??
    currentEntry?.provider ??
    inferModelProvider(input.currentModel);

  if (preferredRaw) {
    const preferredEntry = findModelInCatalog(preferredRaw, catalog);
    const preferredProvider =
      preferredEntry?.provider ?? inferModelProvider(preferredRaw);
    const targetTier = preferredEntry?.tier ?? input.taskComplexity;

    if (preferredProvider === provider) {
      const resolvedModel = preferredEntry?.modelId ?? preferredRaw;
      return {
        resolvedModel,
        provider,
        tier: targetTier,
        compatible: true,
        matchType: "exact_preferred",
        reason: `Matched preferred model "${resolvedModel}" on provider "${provider}".`,
      };
    }

    const equivalent =
      pickBestModelForProviderTier(
        provider,
        targetTier,
        catalog,
        preferredEntry?.inputPricePerM
      ) ??
      pickBestModelForProviderTier(provider, input.taskComplexity, catalog);

    if (equivalent) {
      return {
        resolvedModel: equivalent.modelId,
        provider,
        tier: equivalent.tier,
        compatible: true,
        matchType: "cross_provider_equivalent",
        reason: `Mapped preferred model "${preferredRaw}" (${targetTier}) to "${equivalent.modelId}" for provider "${provider}".`,
      };
    }
  }

  const currentTier: TaskComplexity = currentEntry?.tier ?? "medium";
  if (TIER_RANK[currentTier] >= TIER_RANK[input.taskComplexity]) {
    const resolvedModel = currentEntry?.modelId ?? input.currentModel;
    return {
      resolvedModel,
      provider,
      tier: currentTier,
      compatible: true,
      matchType: "current_model",
      reason: `Current model "${resolvedModel}" (${currentTier}) satisfies task complexity "${input.taskComplexity}".`,
    };
  }

  const upgradeCandidate =
    pickBestModelForProviderTier(provider, input.taskComplexity, catalog) ??
    catalog.find((m) => m.tier === input.taskComplexity) ??
    currentEntry;

  return {
    resolvedModel: upgradeCandidate?.modelId ?? input.currentModel,
    provider,
    tier: upgradeCandidate?.tier ?? input.taskComplexity,
    compatible: false,
    matchType: "upgrade_required",
    reason: `Current model "${input.currentModel}" (${currentTier}) is below required task complexity "${input.taskComplexity}"; use "${upgradeCandidate?.modelId ?? "a higher-tier model"}".`,
  };
}
