import "reflect-metadata";
import { existsSync } from "node:fs";
import path from "node:path";
import type { INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import helmet from "helmet";
import { AppModule } from "./app.module.js";
import { validateApiSecurityConfig, type ApiConfig } from "./config.js";
import { createRateLimitMiddleware } from "./http/rate-limiter.js";

export async function createHivemarkApiApp(
  config: ApiConfig
): Promise<INestApplication> {
  validateApiSecurityConfig(config);

  const app = await NestFactory.create<NestExpressApplication>(
    AppModule.forRoot(config),
    {
      logger: ["error", "warn"],
    }
  );

  if (process.env.HIVEMARK_TRUST_PROXY === "true") {
    app.set("trust proxy", 1);
  }

  app.useBodyParser("json", { limit: "8mb" });
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: "same-site" },
      frameguard: { action: "deny" },
      referrerPolicy: { policy: "strict-origin-when-cross-origin" },
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
          fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
          imgSrc: ["'self'", "data:", "blob:", "https:"],
          connectSrc: ["'self'", "ws:", "wss:", "https:"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
    })
  );
  app.use(createRateLimitMiddleware());
  app.enableCors({
    origin: config.corsOrigins,
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  });

  // Serve built @hivemark/web SPA automatically when running in Docker / production bundle
  const webDistDir = path.resolve(import.meta.dirname, "../../web/dist");
  const webIndexPath = path.join(webDistDir, "index.html");
  if (existsSync(webIndexPath)) {
    app.useStaticAssets(webDistDir, { index: false });
    const expressApp = app.getHttpAdapter().getInstance();
    expressApp.get(
      /^(?!\/api(?:\/|$)|\/socket\.io(?:\/|$)).*/,
      (_req: unknown, res: { sendFile: (p: string) => void }) => {
        res.sendFile(webIndexPath);
      }
    );
  }

  return app;
}
