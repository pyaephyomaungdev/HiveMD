import { Controller, Get, Inject, Query } from "@nestjs/common";
import { HivemarkRuntime } from "../hivemark/hivemark.provider.js";

@Controller("api/logs")
export class LogsController {
  constructor(
    @Inject(HivemarkRuntime) private readonly runtime: HivemarkRuntime
  ) {}

  @Get()
  async listLogs(
    @Query("taskId") taskId?: string,
    @Query("agentId") agentId?: string,
    @Query("limit") limitRaw?: string
  ) {
    const repo = this.runtime.service.getRepository();
    const workspace = this.runtime.service.getWorkspace();
    const parsedLimit = limitRaw ? Number.parseInt(limitRaw, 10) : 100;

    const logs = await repo.listLogs(workspace.id, {
      taskId: taskId || undefined,
      agentId: agentId || undefined,
      limit: Number.isFinite(parsedLimit) ? parsedLimit : 100,
    });

    return { logs };
  }
}
