import {
  createHash,
  createHmac,
  createPublicKey,
  createVerify,
  timingSafeEqual,
  type JsonWebKeyInput,
} from "node:crypto";
import { verifyToken } from "@clerk/backend";
import {
  ForbiddenException,
  Inject,
  Injectable,
  SetMetadata,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { HivemarkRepository, WorkspaceRole } from "@hivemark/db";
import type { Request } from "express";
import type { ApiConfig } from "../config.js";
import { HivemarkRuntime } from "../hivemark/hivemark.provider.js";
import { API_CONFIG } from "../tokens.js";

export const IS_PUBLIC_KEY = "hivemark_is_public";
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

export const ROLES_KEY = "hivemark_required_roles";
export const RequireRole = (...roles: WorkspaceRole[]) =>
  SetMetadata(ROLES_KEY, roles);

export const SESSION_COOKIE_NAME = "hm_session";

export interface AuthPrincipal {
  mode:
    | "local"
    | "admin_token"
    | "workspace_token"
    | "agent_token"
    | "clerk_jwt"
    | "cf_access_jwt";
  subject: string;
  role: WorkspaceRole;
  authVia: "bearer" | "cookie" | "cf_header" | "local";
  tokenId?: string;
}

const ROLE_RANK: Record<WorkspaceRole, number> = {
  viewer: 1,
  agent: 2,
  admin: 3,
};

export function hasRequiredRole(
  actual: WorkspaceRole,
  allowed: WorkspaceRole[]
): boolean {
  if (allowed.length === 0) return true;
  const minRank = Math.min(...allowed.map((r) => ROLE_RANK[r]));
  return ROLE_RANK[actual] >= minRank;
}

export function sha256Buffer(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function constantTimeStringMatch(a: string, b: string): boolean {
  const hashA = sha256Buffer(a);
  const hashB = sha256Buffer(b);
  return hashA.length === hashB.length && timingSafeEqual(hashA, hashB);
}

function getCookieSigningSecret(config: ApiConfig): string {
  const seed =
    config.adminToken ||
    config.clerkSecretKey ||
    config.agentApiToken ||
    config.cfAccessAud ||
    "local-ephemeral-session-seed";
  return sha256Hex(`hivemd-session:${seed}`);
}

export function createSessionCookieValue(
  rawToken: string,
  config: ApiConfig,
  ttlSeconds = 60 * 60 * 24 * 7
): string {
  const tokenHash = sha256Hex(rawToken);
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = `${tokenHash}.${exp}`;
  const sig = createHmac("sha256", getCookieSigningSecret(config))
    .update(payload)
    .digest("base64url");
  return `${payload}.${sig}`;
}

export function verifySessionCookieValue(
  cookieValue: string,
  config: ApiConfig
): { tokenHash: string } | null {
  const parts = cookieValue.split(".");
  if (parts.length !== 3) return null;
  const [tokenHash, expStr, sig] = parts;
  if (!tokenHash || !expStr || !sig) return null;
  const exp = Number.parseInt(expStr, 10);
  if (!Number.isFinite(exp) || exp * 1000 <= Date.now()) {
    return null;
  }
  const payload = `${tokenHash}.${expStr}`;
  const expectedSig = createHmac("sha256", getCookieSigningSecret(config))
    .update(payload)
    .digest("base64url");
  if (!constantTimeStringMatch(sig, expectedSig)) {
    return null;
  }
  return { tokenHash };
}

export function extractCookieValue(
  cookieHeader: string | undefined,
  name: string
): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const eqIdx = part.indexOf("=");
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key === name) {
      try {
        return decodeURIComponent(part.slice(eqIdx + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

type CfJwk = JsonWebKeyInput["key"] & {
  kid?: string;
};

const cfJwksCache = new Map<
  string,
  { keys: CfJwk[]; fetchedAt: number }
>();

async function verifyCloudflareAccessJwt(
  jwt: string,
  teamDomain: string,
  expectedAud: string
): Promise<{ sub: string; email?: string } | null> {
  const parts = jwt.split(".");
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(
      Buffer.from(parts[0]!, "base64url").toString("utf8")
    ) as { kid?: string; alg?: string };
    const payload = JSON.parse(
      Buffer.from(parts[1]!, "base64url").toString("utf8")
    ) as {
      aud?: string | string[];
      iss?: string;
      exp?: number;
      nbf?: number;
      sub?: string;
      email?: string;
    };

    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof payload.exp !== "number" || payload.exp <= nowSec) return null;
    if (typeof payload.nbf === "number" && payload.nbf > nowSec + 30) {
      return null;
    }
    const cleanDomain = teamDomain.replace(/^https?:\/\//, "").replace(/\/+$/, "");
    if (payload.iss !== `https://${cleanDomain}`) return null;

    const audList = Array.isArray(payload.aud)
      ? payload.aud
      : typeof payload.aud === "string"
        ? [payload.aud]
        : [];
    if (!audList.includes(expectedAud)) return null;
    if (header.alg !== "RS256" || !header.kid) return null;

    const cached = cfJwksCache.get(cleanDomain);
    let keys = cached?.keys;
    if (!cached || Date.now() - cached.fetchedAt > 5 * 60_000) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5_000);
      try {
        const res = await fetch(
          `https://${cleanDomain}/cdn-cgi/access/certs`,
          { signal: controller.signal }
        );
        if (!res.ok) return null;
        const body = (await res.json()) as { keys?: CfJwk[] };
        keys = body.keys ?? [];
        cfJwksCache.set(cleanDomain, { keys, fetchedAt: Date.now() });
      } finally {
        clearTimeout(timer);
      }
    }

    const matchingKey = keys?.find((k) => k.kid === header.kid);
    if (!matchingKey) return null;

    const pubKey = createPublicKey({
      key: matchingKey,
      format: "jwk",
    });
    const verifier = createVerify("RSA-SHA256");
    verifier.update(`${parts[0]}.${parts[1]}`);
    verifier.end();
    const valid = verifier.verify(
      pubKey,
      Buffer.from(parts[2]!, "base64url")
    );
    if (!valid || !payload.sub) return null;
    return { sub: payload.sub, email: payload.email };
  } catch {
    return null;
  }
}

async function resolveRawTokenPrincipal(
  token: string,
  config: ApiConfig,
  repo: HivemarkRepository | undefined,
  authVia: "bearer" | "cookie"
): Promise<AuthPrincipal | null> {
  if (config.adminToken && constantTimeStringMatch(token, config.adminToken)) {
    return {
      mode: "admin_token",
      subject: "workspace-admin",
      role: "admin",
      authVia,
    };
  }

  if (
    config.agentApiToken &&
    constantTimeStringMatch(token, config.agentApiToken)
  ) {
    return {
      mode: "agent_token",
      subject: "agent-api-token",
      role: "agent",
      authVia,
    };
  }

  if (repo) {
    const matched = await repo.verifyWorkspaceTokenHash(sha256Hex(token));
    if (matched) {
      return {
        mode: "workspace_token",
        subject: matched.token.name,
        role: matched.token.role,
        authVia,
        tokenId: matched.token.id,
      };
    }
  }

  if (config.authMode === "clerk" && config.clerkSecretKey) {
    try {
      const payload = await verifyToken(token, {
        secretKey: config.clerkSecretKey,
      });
      if (payload.sub) {
        return {
          mode: "clerk_jwt",
          subject: payload.sub,
          role: "admin",
          authVia,
        };
      }
    } catch {
      return null;
    }
  }

  return null;
}

export async function authenticateBearerToken(
  rawAuthHeader: string | undefined,
  config: ApiConfig,
  repo?: HivemarkRepository,
  cookieHeader?: string,
  cfAccessJwtHeader?: string
): Promise<AuthPrincipal | null> {
  if (rawAuthHeader) {
    const match = rawAuthHeader.match(/^Bearer\s+(.+)$/i);
    const token = match?.[1]?.trim();
    if (token) {
      const principal = await resolveRawTokenPrincipal(
        token,
        config,
        repo,
        "bearer"
      );
      if (principal) return principal;
    }
  }

  if (cookieHeader) {
    const cookieVal = extractCookieValue(cookieHeader, SESSION_COOKIE_NAME);
    if (cookieVal) {
      const verified = verifySessionCookieValue(cookieVal, config);
      if (verified) {
        if (
          config.adminToken &&
          constantTimeStringMatch(verified.tokenHash, sha256Hex(config.adminToken))
        ) {
          return {
            mode: "admin_token",
            subject: "workspace-admin",
            role: "admin",
            authVia: "cookie",
          };
        }
        if (
          config.agentApiToken &&
          constantTimeStringMatch(
            verified.tokenHash,
            sha256Hex(config.agentApiToken)
          )
        ) {
          return {
            mode: "agent_token",
            subject: "agent-api-token",
            role: "agent",
            authVia: "cookie",
          };
        }
        if (repo) {
          const matched = await repo.verifyWorkspaceTokenHash(
            verified.tokenHash
          );
          if (matched) {
            return {
              mode: "workspace_token",
              subject: matched.token.name,
              role: matched.token.role,
              authVia: "cookie",
              tokenId: matched.token.id,
            };
          }
        }
      }
    }
  }

  if (
    config.authMode === "cloudflare_access" &&
    cfAccessJwtHeader &&
    config.cfAccessTeamDomain &&
    config.cfAccessAud
  ) {
    const cfClaims = await verifyCloudflareAccessJwt(
      cfAccessJwtHeader,
      config.cfAccessTeamDomain,
      config.cfAccessAud
    );
    if (cfClaims) {
      return {
        mode: "cf_access_jwt",
        subject: cfClaims.email ?? cfClaims.sub,
        role: "admin",
        authVia: "cf_header",
      };
    }
  }

  return null;
}

function isSameOriginMutationAllowed(
  req: Request,
  config: ApiConfig
): boolean {
  const secFetchSite = req.headers["sec-fetch-site"];
  if (secFetchSite === "same-origin") {
    return true;
  }
  const origin = req.headers.origin;
  if (typeof origin === "string" && origin.length > 0) {
    if (config.corsOrigins.includes(origin)) {
      return true;
    }
    const host = req.headers.host;
    if (host) {
      try {
        const parsed = new URL(origin);
        return parsed.host === host;
      } catch {
        return false;
      }
    }
    return false;
  }
  return false;
}

@Injectable()
export class HivemarkAuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(HivemarkRuntime) private readonly runtime: HivemarkRuntime
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context
      .switchToHttp()
      .getRequest<Request & { principal?: AuthPrincipal }>();

    const repo = this.runtime.service.getRepository();
    const cfHeader =
      typeof req.headers["cf-access-jwt-assertion"] === "string"
        ? req.headers["cf-access-jwt-assertion"]
        : undefined;

    const principal = await authenticateBearerToken(
      req.headers.authorization,
      this.config,
      repo,
      req.headers.cookie,
      cfHeader
    );

    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      if (principal) {
        req.principal = principal;
      } else if (this.config.authMode === "local") {
        req.principal = {
          mode: "local",
          subject: "local-user",
          role: "admin",
          authVia: "local",
        };
      }
      return true;
    }

    if (this.config.authMode === "local") {
      req.principal = principal ?? {
        mode: "local",
        subject: "local-user",
        role: "admin",
        authVia: "local",
      };
      return true;
    }

    if (!principal) {
      throw new UnauthorizedException(
        `Missing or invalid credentials (${this.config.authMode} mode)`
      );
    }

    const isMutation = !["GET", "HEAD", "OPTIONS"].includes(
      req.method.toUpperCase()
    );

    if (principal.authVia === "cookie" && isMutation) {
      if (!isSameOriginMutationAllowed(req, this.config)) {
        throw new ForbiddenException(
          "Cross-origin state-changing request blocked by CSRF protection"
        );
      }
    }

    const explicitRoles = this.reflector.getAllAndOverride<
      WorkspaceRole[] | undefined
    >(ROLES_KEY, [context.getHandler(), context.getClass()]);
    const requiredRoles: WorkspaceRole[] = explicitRoles?.length
      ? explicitRoles
      : isMutation
        ? ["agent", "admin"]
        : ["viewer", "agent", "admin"];

    if (!hasRequiredRole(principal.role, requiredRoles)) {
      throw new ForbiddenException(
        `Role "${principal.role}" is not permitted to perform this action`
      );
    }

    req.principal = principal;
    return true;
  }
}
