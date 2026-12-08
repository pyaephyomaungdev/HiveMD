import {
  All,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Inject,
  Post,
  Req,
  Res,
} from "@nestjs/common";
import {
  connectIdes,
  detectInstalledIdes,
  handleHivemarkMcpHttpRequest,
} from "@hivemark/mcp-server";
import type { Request, Response } from "express";
import { z } from "zod";
import { RequireRole, type AuthPrincipal } from "../auth/auth.guard.js";
import type { ApiConfig } from "../config.js";
import { HivemarkRuntime } from "../hivemark/hivemark.provider.js";
import { EventsGateway } from "../realtime/events.gateway.js";
import { API_CONFIG } from "../tokens.js";

const ConnectIdesBodySchema = z.object({
  targets: z
    .array(
      z.enum([
        "antigravity",
        "claude-code",
        "cursor",
        "zcode",
        "codex",
        "gemini-cli",
        "opencode",
      ])
    )
    .optional(),
  transport: z.enum(["stdio", "http"]).default("stdio"),
  scope: z.enum(["global", "project", "both"]).default("global"),
  remove: z.boolean().default(false),
});

@Controller("api/mcp")
export class McpController {
  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(HivemarkRuntime) private readonly runtime: HivemarkRuntime,
    @Inject(EventsGateway) private readonly events: EventsGateway
  ) {}

  private assertLocalPersonalMode(): void {
    if (this.config.authMode !== "local") {
      throw new ForbiddenException(
        "IDE auto-connect is only available in local personal mode."
      );
    }
  }

  @Get("ides")
  async listDetectedIdes() {
    this.assertLocalPersonalMode();
    const ides = await detectInstalledIdes({
      projectRoot: this.runtime.service.defaultRepoRoot,
    });
    return { ides };
  }

  @Post("connect")
  async connectDetectedIdes(@Body() rawBody: unknown) {
    this.assertLocalPersonalMode();
    const body = ConnectIdesBodySchema.parse(rawBody ?? {});
    const remoteUrl =
      body.transport === "http"
        ? `http://${this.config.host}:${this.config.port}/api/mcp`
        : undefined;
    const results = await connectIdes({
      targets: body.targets,
      scope: body.scope,
      vaultPath: this.runtime.service.vaultPath,
      projectRoot: this.runtime.service.defaultRepoRoot,
      remoteUrl,
      remove: body.remove,
    });
    return { results };
  }

  @RequireRole("viewer", "agent", "admin")
  @All()
  async handleMcp(
    @Req() req: Request & { principal?: AuthPrincipal },
    @Res() res: Response,
    @Body() body: unknown
  ) {
    const parsedBody =
      req.method === "POST" && body !== undefined ? body : undefined;
    await handleHivemarkMcpHttpRequest(this.runtime.service, req, res, parsedBody, {
      readOnly: req.principal?.role === "viewer",
      onMutation: (ev) => {
        this.events.emitEvent(ev);
      },
    });
  }
}
