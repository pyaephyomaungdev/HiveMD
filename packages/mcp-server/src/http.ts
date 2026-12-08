import { createHash, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {
  createHivemarkMcpServer,
  type HivemarkMcpServerOptions,
} from "./mcp.js";
import type { HivemarkService } from "./service.js";

const DEFAULT_MAX_MCP_BODY_BYTES = 1024 * 1024; // 1 MB

export interface HivemarkMcpHttpSecurityOptions extends HivemarkMcpServerOptions {
  allowedHosts?: string[];
  allowedOrigins?: string[];
  expectedBearerToken?: string;
  maxBodyBytes?: number;
}

function sha256Buffer(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

function normalizeHostHeader(rawHost: string | undefined): string {
  if (!rawHost) return "";
  return rawHost.trim().toLowerCase();
}

function isAllowedHost(rawHost: string | undefined, allowedHosts: string[]): boolean {
  const normalized = normalizeHostHeader(rawHost);
  if (!normalized) return false;
  const hostWithoutPort = normalized.startsWith("[")
    ? normalized.replace(/\]:\d+$/, "]")
    : normalized.replace(/:\d+$/, "");
  return allowedHosts.some((candidate) => {
    const c = candidate.trim().toLowerCase();
    return c === normalized || c === hostWithoutPort;
  });
}

function sendJsonError(
  res: ServerResponse,
  statusCode: number,
  error: string,
  message: string
): void {
  if (res.headersSent) return;
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify({ error, message }));
}

async function readJsonBodyWithLimit(
  req: IncomingMessage,
  maxBytes: number
): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;

  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      const err = new Error(`MCP request body exceeds ${maxBytes} bytes`);
      (err as { statusCode?: number }).statusCode = 413;
      throw err;
    }
    chunks.push(buf);
  }

  if (chunks.length === 0) return undefined;
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return undefined;
  return JSON.parse(raw);
}

export async function handleHivemarkMcpHttpRequest(
  service: HivemarkService,
  req: IncomingMessage,
  res: ServerResponse,
  parsedBody?: unknown,
  options?: HivemarkMcpHttpSecurityOptions
): Promise<void> {
  if (options?.allowedHosts && options.allowedHosts.length > 0) {
    if (!isAllowedHost(req.headers.host, options.allowedHosts)) {
      sendJsonError(
        res,
        403,
        "ForbiddenHost",
        `Disallowed Host header: "${req.headers.host ?? ""}"`
      );
      return;
    }
  }

  const originHeader = req.headers.origin;
  if (
    typeof originHeader === "string" &&
    originHeader.length > 0 &&
    options?.allowedOrigins
  ) {
    if (!options.allowedOrigins.includes(originHeader)) {
      sendJsonError(
        res,
        403,
        "ForbiddenOrigin",
        `Disallowed Origin header: "${originHeader}"`
      );
      return;
    }
  }

  if (options?.expectedBearerToken) {
    const authHeader = req.headers.authorization;
    const match =
      typeof authHeader === "string" ? authHeader.match(/^Bearer\s+(.+)$/i) : null;
    const token = match?.[1]?.trim() ?? "";
    const providedHash = sha256Buffer(token);
    const expectedHash = sha256Buffer(options.expectedBearerToken);
    if (
      !token ||
      providedHash.length !== expectedHash.length ||
      !timingSafeEqual(providedHash, expectedHash)
    ) {
      sendJsonError(
        res,
        401,
        "Unauthorized",
        "Missing or invalid Bearer token for MCP HTTP endpoint"
      );
      return;
    }
  }

  let bodyToUse = parsedBody;
  if (bodyToUse === undefined && req.method === "POST") {
    const maxBytes = options?.maxBodyBytes ?? DEFAULT_MAX_MCP_BODY_BYTES;
    const contentLength = Number.parseInt(
      req.headers["content-length"] ?? "",
      10
    );
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      sendJsonError(
        res,
        413,
        "PayloadTooLarge",
        `MCP request body exceeds ${maxBytes} bytes`
      );
      return;
    }
    try {
      bodyToUse = await readJsonBodyWithLimit(req, maxBytes);
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode ?? 400;
      sendJsonError(
        res,
        status,
        status === 413 ? "PayloadTooLarge" : "InvalidJson",
        err instanceof Error ? err.message : "Invalid JSON body"
      );
      return;
    }
  }

  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });
  const server = createHivemarkMcpServer(service, options);

  res.on("close", () => {
    void transport.close().catch(() => undefined);
    void server.close().catch(() => undefined);
  });

  await server.connect(transport);
  await transport.handleRequest(req, res, bodyToUse);
}
