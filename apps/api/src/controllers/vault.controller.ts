import { access } from "node:fs/promises";
import path from "node:path";
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  NotFoundException,
  Post,
  Put,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { z } from "zod";
import { assertWithinVault } from "@hivemark/core";
import { RequireRole, type AuthPrincipal } from "../auth/auth.guard.js";
import type { ApiConfig } from "../config.js";
import { HivemarkRuntime } from "../hivemark/hivemark.provider.js";
import { EventsGateway } from "../realtime/events.gateway.js";
import { API_CONFIG } from "../tokens.js";

const WriteVaultFileBodySchema = z.object({
  relPath: z.string().min(1),
  content: z.string(),
});

const CreateVaultFolderBodySchema = z.object({
  relPath: z.string().min(1),
});

const RenameVaultFileBodySchema = z.object({
  fromRelPath: z.string().min(1),
  toRelPath: z.string().min(1),
});

const UploadVaultAssetBodySchema = z.object({
  filename: z.string().min(1),
  mimeType: z.string().min(1),
  dataBase64: z.string().min(1),
});

/** Canonical vault-relative path: resolves `.`/`..`/duplicate slashes and strips leading slashes. */
function normalizeVaultRelPath(relPath: string): string {
  const posix = path.posix.normalize(relPath.replace(/\\/g, "/").trim());
  return posix.replace(/^(\.\/|\/)+/, "");
}

function isAgentProtectedPath(relPath: string): boolean {
  return normalizeVaultRelPath(relPath).toLowerCase().startsWith("tasks/");
}

@Controller("api/vault")
export class VaultController {
  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(HivemarkRuntime) private readonly runtime: HivemarkRuntime,
    @Inject(EventsGateway) private readonly events: EventsGateway
  ) {}

  @Get("tree")
  async getTree() {
    const workspace = this.runtime.service.getWorkspace();
    const tree = await this.runtime.service.listVaultTree();
    return {
      vaultName: workspace.name,
      storage: "local",
      tree,
    };
  }

  @Get("file")
  async getFile(@Query("path") relPath?: string) {
    if (!relPath) {
      throw new BadRequestException("Missing required query parameter: path");
    }
    try {
      return await this.runtime.service.readVaultFile(relPath);
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      if (err.code === "ENOENT") {
        throw new NotFoundException(`Vault file not found: ${relPath}`);
      }
      throw error;
    }
  }

  @Put("file")
  @HttpCode(HttpStatus.OK)
  async updateFile(
    @Body() rawBody: unknown,
    @Req() req: Request & { principal?: AuthPrincipal }
  ) {
    const body = WriteVaultFileBodySchema.parse(rawBody);
    const normalized = normalizeVaultRelPath(body.relPath);
    if (isAgentProtectedPath(normalized) && req.principal?.role === "agent") {
      throw new ForbiddenException(
        "Agent tokens cannot directly overwrite tasks/*.md; use task lifecycle endpoints or MCP tools."
      );
    }
    const result = await this.runtime.service.writeVaultFile(
      body.relPath,
      body.content
    );
    this.events.emitEvent({ type: "vault.synced", relPath: result.relPath });
    return result;
  }

  @Post("file")
  async createFile(
    @Body() rawBody: unknown,
    @Req() req: Request & { principal?: AuthPrincipal }
  ) {
    const body = WriteVaultFileBodySchema.parse(rawBody);
    const normalized = normalizeVaultRelPath(body.relPath);
    if (isAgentProtectedPath(normalized) && req.principal?.role === "agent") {
      throw new ForbiddenException(
        "Agent tokens cannot directly create tasks/*.md; use POST /api/tasks or create_task."
      );
    }
    const absPath = await assertWithinVault(
      this.runtime.service.vaultPath,
      normalized
    );

    let exists = false;
    try {
      await access(absPath);
      exists = true;
    } catch {
      exists = false;
    }
    if (exists) {
      throw new ConflictException(`Vault file already exists: ${normalized}`);
    }

    const result = await this.runtime.service.writeVaultFile(
      normalized,
      body.content
    );
    this.events.emitEvent({ type: "vault.synced", relPath: result.relPath });
    return result;
  }

  @Post("folder")
  async createFolder(@Body() rawBody: unknown) {
    const body = CreateVaultFolderBodySchema.parse(rawBody);
    return this.runtime.service.createVaultFolder(body.relPath);
  }

  @RequireRole("admin")
  @Delete("file")
  async deleteFile(@Query("path") relPath?: string) {
    if (!relPath) {
      throw new BadRequestException("Missing required query parameter: path");
    }
    try {
      const result = await this.runtime.service.deleteVaultFile(relPath);
      this.events.emitEvent({ type: "vault.deleted", relPath: result.relPath });
      return { deleted: true, relPath: result.relPath };
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      if (err.code === "ENOENT") {
        throw new NotFoundException(`Vault file not found: ${relPath}`);
      }
      throw error;
    }
  }

  @Get("search")
  async searchContent(@Query("q") q?: string) {
    const query = q ?? "";
    const results = await this.runtime.service.searchVaultContent(query);
    return { query, results };
  }

  @RequireRole("admin")
  @Post("rename")
  @HttpCode(HttpStatus.OK)
  async renameFile(@Body() rawBody: unknown) {
    const body = RenameVaultFileBodySchema.parse(rawBody);
    try {
      const result = await this.runtime.service.renameVaultFile(
        body.fromRelPath,
        body.toRelPath
      );
      this.events.emitEvent({ type: "vault.synced", relPath: result.toRelPath });
      return result;
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      if (err.code === "ENOENT") {
        throw new NotFoundException(
          `Vault file not found: ${body.fromRelPath}`
        );
      }
      if (err.code === "EEXIST") {
        throw new ConflictException(
          `Vault file already exists: ${body.toRelPath}`
        );
      }
      throw error;
    }
  }

  @Post("asset")
  async uploadAsset(@Body() rawBody: unknown) {
    const body = UploadVaultAssetBodySchema.parse(rawBody);
    return this.runtime.service.saveVaultAsset(body);
  }

  @Get("asset")
  async getAsset(
    @Query("path") relPath: string | undefined,
    @Res() res: Response
  ) {
    if (!relPath) {
      throw new BadRequestException("Missing required query parameter: path");
    }
    try {
      const { buffer, mimeType } =
        await this.runtime.service.readVaultAsset(relPath);
      res.setHeader("Content-Type", mimeType);
      res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader(
        "Cache-Control",
        this.config.authMode === "local"
          ? "public, max-age=3600"
          : "private, max-age=3600"
      );
      res.send(buffer);
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      if (err.code === "ENOENT") {
        throw new NotFoundException(`Vault asset not found: ${relPath}`);
      }
      throw error;
    }
  }
}
