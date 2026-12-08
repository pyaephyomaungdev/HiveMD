import type { NextFunction, Request, Response } from "express";

interface BucketEntry {
  timestamps: number[];
}

export class SlidingWindowLimiter {
  private readonly buckets = new Map<string, BucketEntry>();
  private readonly cleanupTimer: ReturnType<typeof setInterval>;

  constructor(private readonly windowMs: number = 60_000) {
    this.cleanupTimer = setInterval(() => {
      const cutoff = Date.now() - this.windowMs;
      for (const [key, entry] of this.buckets.entries()) {
        entry.timestamps = entry.timestamps.filter((ts) => ts > cutoff);
        if (entry.timestamps.length === 0) {
          this.buckets.delete(key);
        }
      }
    }, Math.max(this.windowMs, 30_000));
    this.cleanupTimer.unref?.();
  }

  consume(key: string, maxRequests: number, now: number = Date.now()): {
    allowed: boolean;
    retryAfterSec: number;
  } {
    const cutoff = now - this.windowMs;
    const entry = this.buckets.get(key) ?? { timestamps: [] };
    entry.timestamps = entry.timestamps.filter((ts) => ts > cutoff);

    if (entry.timestamps.length >= maxRequests) {
      const oldest = entry.timestamps[0] ?? now;
      const retryAfterSec = Math.max(
        1,
        Math.ceil((oldest + this.windowMs - now) / 1000)
      );
      this.buckets.set(key, entry);
      return { allowed: false, retryAfterSec };
    }

    entry.timestamps.push(now);
    this.buckets.set(key, entry);
    return { allowed: true, retryAfterSec: 0 };
  }

  isBlocked(key: string, maxRequests: number, now: number = Date.now()): {
    blocked: boolean;
    retryAfterSec: number;
  } {
    const cutoff = now - this.windowMs;
    const entry = this.buckets.get(key);
    if (!entry) return { blocked: false, retryAfterSec: 0 };
    entry.timestamps = entry.timestamps.filter((ts) => ts > cutoff);
    if (entry.timestamps.length < maxRequests) {
      return { blocked: false, retryAfterSec: 0 };
    }
    const oldest = entry.timestamps[0] ?? now;
    return {
      blocked: true,
      retryAfterSec: Math.max(
        1,
        Math.ceil((oldest + this.windowMs - now) / 1000)
      ),
    };
  }
}

function getClientIp(req: Request): string {
  const trustProxy = Boolean(req.app?.get?.("trust proxy"));
  if (trustProxy) {
    const fwd = req.headers["x-forwarded-for"];
    if (typeof fwd === "string" && fwd.trim()) {
      return fwd.split(",")[0]!.trim();
    }
    if (req.ip) return req.ip;
  }
  return req.socket.remoteAddress || req.ip || "unknown";
}

export function createRateLimitMiddleware() {
  const generalLimiter = new SlidingWindowLimiter(60_000);
  const authFailLimiter = new SlidingWindowLimiter(60_000);

  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = getClientIp(req);
    const urlPath = req.path || req.originalUrl.split("?")[0] || "/";

    if (urlPath.startsWith("/api/auth/session") || urlPath.startsWith("/api/")) {
      const authStatus = authFailLimiter.isBlocked(`authfail:${ip}`, 10);
      if (authStatus.blocked) {
        res.setHeader("Retry-After", String(authStatus.retryAfterSec));
        res.status(429).json({
          error: "TooManyRequests",
          message:
            "Too many failed authentication attempts. Please retry shortly.",
        });
        return;
      }
    }

    let bucket = `gen:${ip}`;
    let limit = 240;
    if (urlPath === "/api/vault/asset" && req.method === "POST") {
      bucket = `upload:${ip}`;
      limit = 30;
    } else if (urlPath === "/api/vault/search") {
      bucket = `search:${ip}`;
      limit = 60;
    } else if (urlPath === "/api/auth/session" && req.method === "POST") {
      bucket = `login:${ip}`;
      limit = 20;
    }

    const result = generalLimiter.consume(bucket, limit);
    if (!result.allowed) {
      res.setHeader("Retry-After", String(result.retryAfterSec));
      res.status(429).json({
        error: "TooManyRequests",
        message: "Rate limit exceeded. Please slow down.",
      });
      return;
    }

    res.on("finish", () => {
      if (res.statusCode === 401) {
        authFailLimiter.consume(`authfail:${ip}`, 10);
      }
    });

    next();
  };
}
