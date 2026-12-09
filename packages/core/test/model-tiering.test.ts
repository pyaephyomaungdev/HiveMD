import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BUNDLED_MODEL_CATALOG,
  LITELLM_PRICING_URL,
  OPENROUTER_MODELS_URL,
  classifyModelTier,
  parseLiteLlmCatalog,
  parseOpenRouterCatalog,
  resolveAllowedComplexitiesForModel,
  resolveModelForTask,
  syncModelCatalog,
} from "../src/index.js";

const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((d) => rm(d, { recursive: true, force: true }))
  );
});

describe("model-tiering", () => {
  it("classifies pricing boundaries accurately", () => {
    expect(classifyModelTier(0.99)).toBe("low");
    expect(classifyModelTier(1.0)).toBe("medium");
    expect(classifyModelTier(5.0)).toBe("medium");
    expect(classifyModelTier(5.01)).toBe("high");

    expect(
      classifyModelTier(1.5, { lowMaxInputPerM: 2.0, mediumMaxInputPerM: 10.0 })
    ).toBe("low");
  });

  it("parses OpenRouter and LiteLLM payloads", () => {
    const orModels = parseOpenRouterCatalog({
      data: [
        {
          id: "google/gemini-2.5-flash",
          name: "Gemini 2.5 Flash",
          context_length: 1000000,
          pricing: { prompt: "0.00000015", completion: "0.00000060" },
        },
        {
          id: "anthropic/claude-opus-4",
          name: "Claude Opus 4",
          context_length: 200000,
          pricing: { prompt: "0.000015", completion: "0.000075" },
        },
      ],
    });
    expect(orModels).toHaveLength(2);
    expect(orModels[0]?.tier).toBe("low");
    expect(orModels[0]?.inputPricePerM).toBe(0.15);
    expect(orModels[1]?.tier).toBe("high");

    const llModels = parseLiteLlmCatalog({
      sample_spec: { mode: "chat", input_cost_per_token: 0.000001 },
      "x-ai/grok-3": {
        mode: "chat",
        input_cost_per_token: 0.000003,
        output_cost_per_token: 0.000015,
        max_input_tokens: 131072,
      },
    });
    expect(llModels).toHaveLength(1);
    expect(llModels[0]?.provider).toBe("xai");
    expect(llModels[0]?.tier).toBe("medium");
  });

  it("caches synced OpenRouter catalog for 24h and avoids redundant fetches", async () => {
    const vault = await makeTempDir("hm-model-cache-");
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toBe(OPENROUTER_MODELS_URL);
      return new Response(
        JSON.stringify({
          data: [
            {
              id: "google/gemini-2.5-flash",
              name: "Gemini 2.5 Flash",
              context_length: 1000000,
              pricing: { prompt: "0.00000015", completion: "0.0000006" },
            },
          ],
        }),
        { status: 200 }
      );
    });

    const first = await syncModelCatalog({
      vaultRoot: vault,
      fetchImpl: fetchMock as unknown as typeof fetch,
      now: new Date("2026-12-08T10:00:00Z"),
    });
    expect(first.source).toBe("openrouter");
    expect(first.fromCache).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const cacheFile = await readFile(
      path.join(vault, ".hivemark", "model-cache.json"),
      "utf8"
    );
    expect(cacheFile).toContain("google/gemini-2.5-flash");

    // Second call within 24h hits cache
    const second = await syncModelCatalog({
      vaultRoot: vault,
      fetchImpl: fetchMock as unknown as typeof fetch,
      now: new Date("2026-12-08T18:00:00Z"),
    });
    expect(second.fromCache).toBe(true);
    expect(second.models).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("falls back from OpenRouter to LiteLLM, then to bundled offline catalog", async () => {
    const litellmFallbackFetch = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === OPENROUTER_MODELS_URL) {
        return new Response("down", { status: 503 });
      }
      expect(String(input)).toBe(LITELLM_PRICING_URL);
      return new Response(
        JSON.stringify({
          "z-ai/glm-4.5": {
            mode: "chat",
            input_cost_per_token: 0.0000015,
            output_cost_per_token: 0.000006,
          },
        }),
        { status: 200 }
      );
    });

    const llResult = await syncModelCatalog({
      fetchImpl: litellmFallbackFetch as unknown as typeof fetch,
    });
    expect(llResult.source).toBe("litellm");
    expect(llResult.models[0]?.provider).toBe("zai");

    const offlineFetch = vi.fn(async () => {
      throw new Error("Network offline");
    });
    const bundledResult = await syncModelCatalog({
      fetchImpl: offlineFetch as unknown as typeof fetch,
    });
    expect(bundledResult.source).toBe("bundled");
    expect(bundledResult.models.length).toBe(BUNDLED_MODEL_CATALOG.length);
  });

  it("resolves cross-provider equivalent models and flags under-tiered agents", () => {
    const anthropicRes = resolveModelForTask({
      currentModel: "claude-sonnet-4",
      agentProvider: "anthropic",
      taskComplexity: "high",
      preferredModel: "gemini-4-hydrogen",
    });
    expect(anthropicRes.compatible).toBe(true);
    expect(anthropicRes.matchType).toBe("cross_provider_equivalent");
    expect(anthropicRes.resolvedModel).toBe("anthropic/claude-opus-4");

    const xaiRes = resolveModelForTask({
      currentModel: "grok-3",
      agentProvider: "xai",
      taskComplexity: "high",
      preferredModel: "gemini-4-hydrogen",
    });
    expect(xaiRes.resolvedModel).toBe("x-ai/grok-4");

    const zaiRes = resolveModelForTask({
      currentModel: "glm-4.5",
      agentProvider: "zai",
      taskComplexity: "high",
      preferredModel: "gemini-4-hydrogen",
    });
    expect(zaiRes.resolvedModel).toBe("z-ai/glm-4.5-pro");

    const underTiered = resolveModelForTask({
      currentModel: "google/gemini-2.5-flash",
      taskComplexity: "high",
    });
    expect(underTiered.compatible).toBe(false);
    expect(underTiered.matchType).toBe("upgrade_required");
    expect(underTiered.resolvedModel).toBe("google/gemini-4-hydrogen");

    expect(resolveAllowedComplexitiesForModel("gemini-2.5-flash")).toEqual([
      "low",
    ]);
    expect(resolveAllowedComplexitiesForModel("gemini-2.5-pro")).toEqual([
      "medium",
      "low",
    ]);
    expect(resolveAllowedComplexitiesForModel("gemini-4-hydrogen")).toEqual([
      "high",
      "medium",
      "low",
    ]);
    expect(resolveAllowedComplexitiesForModel("auto")).toEqual([
      "high",
      "medium",
      "low",
    ]);

    const autoLow = resolveModelForTask({
      currentModel: "auto",
      taskComplexity: "low",
    });
    expect(autoLow.compatible).toBe(true);
    expect(autoLow.matchType).toBe("auto_selected");
    expect(autoLow.tier).toBe("low");
  });
});
