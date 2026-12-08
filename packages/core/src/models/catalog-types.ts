import { z } from "zod";
import { TaskComplexitySchema } from "../types.js";

export const ModelProviderSchema = z.enum([
  "google",
  "anthropic",
  "xai",
  "zai",
  "openai",
  "deepseek",
  "other",
]);
export type ModelProvider = z.infer<typeof ModelProviderSchema>;

export const CatalogModelCapabilitiesSchema = z.object({
  reasoning: z.boolean().optional(),
  coding: z.boolean().optional(),
  vision: z.boolean().optional(),
});
export type CatalogModelCapabilities = z.infer<
  typeof CatalogModelCapabilitiesSchema
>;

export const CatalogModelEntrySchema = z.object({
  modelId: z.string().min(1),
  provider: ModelProviderSchema,
  displayName: z.string().min(1),
  inputPricePerM: z.number().nonnegative(),
  outputPricePerM: z.number().nonnegative(),
  tier: TaskComplexitySchema,
  contextWindow: z.number().int().positive().default(128000),
  capabilities: CatalogModelCapabilitiesSchema.default({}),
});
export type CatalogModelEntry = z.infer<typeof CatalogModelEntrySchema>;

export const ModelCacheSourceSchema = z.enum([
  "openrouter",
  "litellm",
  "bundled",
]);
export type ModelCacheSource = z.infer<typeof ModelCacheSourceSchema>;

export const ModelCacheFileSchema = z.object({
  version: z.literal(1),
  source: ModelCacheSourceSchema,
  syncedAt: z.string(),
  expiresAt: z.string(),
  models: z.array(CatalogModelEntrySchema),
});
export type ModelCacheFile = z.infer<typeof ModelCacheFileSchema>;

export interface TierThresholds {
  lowMaxInputPerM: number;
  mediumMaxInputPerM: number;
}
