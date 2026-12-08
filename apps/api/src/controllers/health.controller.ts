import { Controller, Get, Inject, Req } from "@nestjs/common";
import type { Request } from "express";
import { Public, type AuthPrincipal } from "../auth/auth.guard.js";
import type { ApiConfig } from "../config.js";
import { HivemarkRuntime } from "../hivemark/hivemark.provider.js";
import { EventsGateway } from "../realtime/events.gateway.js";
import { API_CONFIG } from "../tokens.js";

@Controller("api/health")
export class HealthController {
  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(HivemarkRuntime) private readonly runtime: HivemarkRuntime,
    @Inject(EventsGateway) private readonly events: EventsGateway
  ) {}

  @Public()
  @Get()
  getHealth(@Req() req: Request & { principal?: AuthPrincipal }) {
    const repo = this.runtime.service.getRepository();
    if (!req.principal && this.config.authMode !== "local") {
      return {
        status: "ok",
        dialect: repo.dialect,
        authMode: this.config.authMode,
      };
    }

    const workspace = this.runtime.service.getWorkspace();
    return {
      status: "ok",
      dialect: repo.dialect,
      authMode: this.config.authMode,
      workspace: {
        id: workspace.id,
        slug: workspace.slug,
        name: workspace.name,
      },
      wsClients: this.events.getConnectedCount(),
    };
  }
}
