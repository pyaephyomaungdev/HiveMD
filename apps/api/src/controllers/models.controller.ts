import { Controller, Get, HttpCode, HttpStatus, Inject, Post } from "@nestjs/common";
import {
  BUNDLED_MODEL_CATALOG,
  classifyModelTier,
  syncModelCatalog,
} from "@hivemark/core";
import type { ApiConfig } from "../config.js";
import { HivemarkRuntime } from "../hivemark/hivemark.provider.js";
import { EventsGateway } from "../realtime/events.gateway.js";
import { API_CONFIG } from "../tokens.js";

@Controller("api/models")
export class ModelsController {
  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(HivemarkRuntime) private readonly runtime: HivemarkRuntime,
    @Inject(EventsGateway) private readonly events: EventsGateway
  ) {}

  @Get()
  async listModels() {
    const repo = this.runtime.service.getRepository();
    const models = await repo.listModelCatalog();
    return {
      models,
      tiers: {
        low: models.filter((m) => m.tier === "low"),
        medium: models.filter((m) => m.tier === "medium"),
        high: models.filter((m) => m.tier === "high"),
      },
    };
  }

  @Post("sync")
  @HttpCode(HttpStatus.OK)
  async syncModels() {
    const cfg = this.runtime.service.getConfig();
    const thresholds = {
      lowMaxInputPerM: cfg.model_tiers.low_max_input_per_m,
      mediumMaxInputPerM: cfg.model_tiers.medium_max_input_per_m,
    };

    const result = this.config.skipRemoteModelSync
      ? {
          source: "bundled" as const,
          models: BUNDLED_MODEL_CATALOG.map((m) => ({
            ...m,
            tier: classifyModelTier(m.inputPricePerM, thresholds),
          })),
        }
      : await syncModelCatalog({
          vaultRoot: this.runtime.service.vaultPath,
          thresholds,
          forceRefresh: true,
        });

    const repo = this.runtime.service.getRepository();
    await repo.upsertModelCatalog(result.models);

    this.events.emitEvent({
      type: "models.synced",
      source: result.source,
      count: result.models.length,
    });

    return {
      source: result.source,
      count: result.models.length,
      models: result.models,
    };
  }
}
