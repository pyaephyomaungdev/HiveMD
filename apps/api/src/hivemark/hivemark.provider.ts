import {
  Inject,
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import type { TaskRecord } from "@hivemark/db";
import { HivemarkService } from "@hivemark/mcp-server";
import type { ApiConfig } from "../config.js";
import { EventsGateway } from "../realtime/events.gateway.js";
import { API_CONFIG } from "../tokens.js";

@Injectable()
export class HivemarkRuntime implements OnModuleInit, OnModuleDestroy {
  private readonly hivemarkService: HivemarkService;

  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(EventsGateway) private readonly events: EventsGateway
  ) {
    this.hivemarkService = new HivemarkService({
      vaultPath: config.vaultPath,
      repoRoot: config.repoRoot,
      databaseUrl: config.databaseUrl,
      workspaceSlug: config.workspaceSlug,
      workspaceName: config.workspaceName,
      skipRemoteModelSync: config.skipRemoteModelSync,
      onSynced: (relPath) => {
        this.events.emitEvent({ type: "vault.synced", relPath });
      },
      onDeleted: (relPath) => {
        this.events.emitEvent({ type: "vault.deleted", relPath });
      },
      onError: (err, relPath) => {
        console.error(
          `[hivemark-api] sync error${relPath ? ` (${relPath})` : ""}: ${err.message}`
        );
      },
    });
  }

  get service(): HivemarkService {
    return this.hivemarkService;
  }

  async onModuleInit(): Promise<void> {
    await this.hivemarkService.initialize();
    this.events.setRepository(this.hivemarkService.getRepository());
    if (this.config.watchVault) {
      await this.hivemarkService.startWatching();
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.hivemarkService.close();
  }

  async releaseTaskLock(taskId: string, actorId: string): Promise<TaskRecord> {
    const result = await this.hivemarkService.releaseTaskLock(taskId, actorId);
    return result.task;
  }
}
