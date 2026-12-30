import {
  Inject,
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import type { TaskRecord } from "@hivemd/db";
import { HivemdService } from "@hivemd/mcp-server";
import type { ApiConfig } from "../config.js";
import { EventsGateway } from "../realtime/events.gateway.js";
import { API_CONFIG } from "../tokens.js";

@Injectable()
export class HivemdRuntime implements OnModuleInit, OnModuleDestroy {
  private readonly hivemdService: HivemdService;

  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(EventsGateway) private readonly events: EventsGateway
  ) {
    this.hivemdService = new HivemdService({
      vaultPath: config.vaultPath,
      repoRoot: config.repoRoot,
      allowClaimsWithoutRepository: !config.repoRoot,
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
          `[hivemd-api] sync error${relPath ? ` (${relPath})` : ""}: ${err.message}`
        );
      },
    });
  }

  get service(): HivemdService {
    return this.hivemdService;
  }

  async onModuleInit(): Promise<void> {
    await this.hivemdService.initialize();
    this.events.setRepository(this.hivemdService.getRepository());
    if (this.config.watchVault) {
      await this.hivemdService.startWatching();
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.hivemdService.close();
  }

  async releaseTaskLock(taskId: string, actorId: string): Promise<TaskRecord> {
    const result = await this.hivemdService.releaseTaskLock(taskId, actorId);
    return result.task;
  }
}
