import { randomBytes } from "node:crypto";
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  NotFoundException,
  Param,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { z } from "zod";
import {
  authenticateBearerToken,
  createSessionCookieValue,
  Public,
  RequireRole,
  SESSION_COOKIE_NAME,
  sha256Hex,
  type AuthPrincipal,
} from "../auth/auth.guard.js";
import type { ApiConfig } from "../config.js";
import { HivemarkRuntime } from "../hivemark/hivemark.provider.js";
import { API_CONFIG } from "../tokens.js";

const CreateSessionSchema = z.object({
  token: z.string().min(1).max(4096),
});

const CreateWorkspaceTokenSchema = z.object({
  name: z.string().trim().min(1).max(80),
  role: z.enum(["admin", "agent", "viewer"]),
  expiresInDays: z.number().int().min(1).max(3650).nullable().optional(),
});

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  if (process.env.HIVEMARK_TRUST_PROXY === "true") {
    const proto = req.headers["x-forwarded-proto"];
    return typeof proto === "string" && proto.toLowerCase().includes("https");
  }
  return false;
}

@Controller("api/auth")
export class AuthController {
  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(HivemarkRuntime) private readonly runtime: HivemarkRuntime
  ) {}

  @Public()
  @Get("me")
  async me(@Req() req: Request & { principal?: AuthPrincipal }) {
    if (this.config.authMode === "local") {
      return {
        authenticated: true,
        authMode: this.config.authMode,
        role: "admin",
        subject: "local-user",
      };
    }

    if (req.principal) {
      return {
        authenticated: true,
        authMode: this.config.authMode,
        role: req.principal.role,
        subject: req.principal.subject,
      };
    }

    return {
      authenticated: false,
      authMode: this.config.authMode,
      role: null,
      subject: null,
    };
  }

  @Public()
  @Post("session")
  @HttpCode(HttpStatus.OK)
  async createSession(
    @Body() rawBody: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response
  ) {
    if (this.config.authMode === "local") {
      return {
        authenticated: true,
        authMode: this.config.authMode,
        role: "admin",
        subject: "local-user",
      };
    }

    const body = CreateSessionSchema.parse(rawBody);
    const repo = this.runtime.service.getRepository();
    const principal = await authenticateBearerToken(
      `Bearer ${body.token}`,
      this.config,
      repo
    );

    if (!principal) {
      throw new UnauthorizedException("Invalid workspace token");
    }

    if (principal.mode === "clerk_jwt") {
      throw new BadRequestException(
        "Clerk JWTs must be sent as Authorization: Bearer headers rather than session cookies"
      );
    }

    const cookieVal = createSessionCookieValue(body.token, this.config);
    const secureFlag = isHttpsRequest(req) ? "; Secure" : "";
    res.setHeader(
      "Set-Cookie",
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(cookieVal)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800${secureFlag}`
    );

    return {
      authenticated: true,
      authMode: this.config.authMode,
      role: principal.role,
      subject: principal.subject,
    };
  }

  @Public()
  @Delete("session")
  @HttpCode(HttpStatus.OK)
  async clearSession(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response
  ) {
    const secureFlag = isHttpsRequest(req) ? "; Secure" : "";
    res.setHeader(
      "Set-Cookie",
      `${SESSION_COOKIE_NAME}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secureFlag}`
    );
    return { authenticated: false };
  }

  @RequireRole("admin")
  @Get("tokens")
  async listTokens() {
    const repo = this.runtime.service.getRepository();
    const workspace = this.runtime.service.getWorkspace();
    const tokens = await repo.listWorkspaceTokens(workspace.id);
    return { tokens };
  }

  @RequireRole("admin")
  @Post("tokens")
  async createToken(
    @Body() rawBody: unknown,
    @Req() req: Request & { principal?: AuthPrincipal }
  ) {
    const body = CreateWorkspaceTokenSchema.parse(rawBody);
    const repo = this.runtime.service.getRepository();
    const workspace = this.runtime.service.getWorkspace();

    const roleTag = body.role === "viewer" ? "view" : body.role;
    const rawSecret = randomBytes(24).toString("base64url");
    const rawToken = `hmd_${roleTag}_${rawSecret}`;
    const tokenPrefix = rawToken.slice(0, 14);
    const tokenHash = sha256Hex(rawToken);
    const expiresAt =
      typeof body.expiresInDays === "number"
        ? new Date(Date.now() + body.expiresInDays * 86_400_000)
        : null;

    const record = await repo.createWorkspaceToken({
      workspaceId: workspace.id,
      name: body.name,
      tokenPrefix,
      tokenHash,
      role: body.role,
      createdBy: req.principal?.subject ?? "admin",
      expiresAt,
    });

    await repo.appendLog({
      workspaceId: workspace.id,
      agentId: req.principal?.subject ?? "admin",
      action: "auth.token_created",
      payload: {
        tokenId: record.id,
        name: record.name,
        role: record.role,
        tokenPrefix: record.tokenPrefix,
      },
    });

    return {
      token: record,
      rawToken,
    };
  }

  @RequireRole("admin")
  @Delete("tokens/:id")
  async revokeToken(
    @Param("id") id: string,
    @Req() req: Request & { principal?: AuthPrincipal }
  ) {
    if (!id.trim()) {
      throw new BadRequestException("Token ID is required");
    }
    const repo = this.runtime.service.getRepository();
    const workspace = this.runtime.service.getWorkspace();
    const revoked = await repo.revokeWorkspaceToken(workspace.id, id.trim());
    if (!revoked) {
      throw new NotFoundException(`Token not found or already revoked: ${id}`);
    }

    await repo.appendLog({
      workspaceId: workspace.id,
      agentId: req.principal?.subject ?? "admin",
      action: "auth.token_revoked",
      payload: { tokenId: id.trim() },
    });

    return { revoked: true, id: id.trim() };
  }
}
