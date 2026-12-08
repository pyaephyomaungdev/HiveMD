import { Module, type DynamicModule } from "@nestjs/common";
import { APP_FILTER, APP_GUARD } from "@nestjs/core";
import { HivemarkAuthGuard } from "./auth/auth.guard.js";
import type { ApiConfig } from "./config.js";
import { AuthController } from "./controllers/auth.controller.js";
import { GraphController } from "./controllers/graph.controller.js";
import { HealthController } from "./controllers/health.controller.js";
import { LogsController } from "./controllers/logs.controller.js";
import { McpController } from "./controllers/mcp.controller.js";
import { ModelsController } from "./controllers/models.controller.js";
import { SystemController } from "./controllers/system.controller.js";
import { TasksController } from "./controllers/tasks.controller.js";
import { VaultController } from "./controllers/vault.controller.js";
import { HivemarkRuntime } from "./hivemark/hivemark.provider.js";
import { DomainExceptionFilter } from "./http/domain-exception.filter.js";
import { EventsGateway } from "./realtime/events.gateway.js";
import { API_CONFIG } from "./tokens.js";

@Module({})
export class AppModule {
  static forRoot(config: ApiConfig): DynamicModule {
    return {
      module: AppModule,
      controllers: [
        HealthController,
        AuthController,
        TasksController,
        GraphController,
        VaultController,
        ModelsController,
        LogsController,
        McpController,
        SystemController,
      ],
      providers: [
        { provide: API_CONFIG, useValue: config },
        EventsGateway,
        HivemarkRuntime,
        { provide: APP_GUARD, useClass: HivemarkAuthGuard },
        { provide: APP_FILTER, useClass: DomainExceptionFilter },
      ],
    };
  }
}
