import { readFile } from "node:fs/promises";
import {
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
  Query,
  Req,
} from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import {
  EvidencePayloadSchema,
  EvidenceRequirementSchema,
  TaskComplexitySchema,
  TaskStatusSchema,
  ReviewTaskIdsSchema,
  assertWithinVault,
  normalizeSlug,
  parseTaskDocument,
  parseTaskScope,
} from "@hivemark/core";
import { RequireRole, type AuthPrincipal } from "../auth/auth.guard.js";
import { HivemarkRuntime } from "../hivemark/hivemark.provider.js";
import { EventsGateway } from "../realtime/events.gateway.js";

const CreateTaskBodySchema = z.object({
  title: z.string().min(1),
  objective: z.string().min(1),
  complexity: TaskComplexitySchema.optional(),
  cluster: z.string().nullable().optional(),
  dependsOn: z.array(z.string()).optional(),
  relatedDocs: z.array(z.string()).optional(),
  evidenceRequired: z.array(EvidenceRequirementSchema).optional(),
  preferredModel: z.string().nullable().optional(),
  agentId: z.string().optional(),
  scope: z.array(z.string().min(1)).max(50).optional(),
});

const ClaimTaskBodySchema = z.object({
  agentId: z.string().min(1).optional(),
  currentModel: z.string().min(1),
  skills: z.array(z.string()).optional(),
  cluster: z.string().optional(),
  taskId: z.string().min(1).optional(),
  worktree: z.boolean().optional(),
});

const HandoffTaskBodySchema = z.object({
  agentId: z.string().min(1).optional(),
  nextComplexity: TaskComplexitySchema.optional(),
  notes: z.string().min(1),
  targetStatus: z.enum(["ready", "review"]).optional(),
});

const CompleteTaskBodySchema = z.object({
  agentId: z.string().min(1).optional(),
  resolvedModel: z.string().nullable().optional(),
  evidence: EvidencePayloadSchema,
});

const ReleaseLockBodySchema = z.object({
  actorId: z.string().min(1).optional(),
});

const RenewLeaseBodySchema = z.object({
  agentId: z.string().min(1).optional(),
});

@Controller("api/tasks")
export class TasksController {
  constructor(
    @Inject(HivemarkRuntime) private readonly runtime: HivemarkRuntime,
    @Inject(EventsGateway) private readonly events: EventsGateway
  ) {}

  @Get()
  async listTasks(
    @Query("status") status?: string,
    @Query("complexity") complexity?: string,
    @Query("cluster") cluster?: string,
    @Query("assignee") assignee?: string,
    @Query("attention") attention?: string
  ) {
    const parsedStatus = status ? TaskStatusSchema.parse(status) : undefined;
    const parsedComplexity = complexity
      ? TaskComplexitySchema.parse(complexity)
      : undefined;

    const filter = {
      status: parsedStatus,
      complexity: parsedComplexity,
      clusterSlug: cluster ? normalizeSlug(cluster) : undefined,
      assignee: assignee || undefined,
    };
    const service = this.runtime.service;
    const tasks = await (attention === "1" ? service.listBoardTasks(filter) : service.listTasks(filter));

    const countsByStatus: Record<string, number> = {
      backlog: 0,
      ready: 0,
      claimed: 0,
      in_progress: 0,
      review: 0,
      done: 0,
    };
    for (const t of tasks) {
      countsByStatus[t.status] = (countsByStatus[t.status] ?? 0) + 1;
    }

    return { tasks, countsByStatus };
  }

  @Get("review-status")
  async reviewStatus(@Query("tasks") tasks: string) {
    const taskIds = ReviewTaskIdsSchema.parse(tasks);
    return { reviews: await this.runtime.service.listTaskReviews(taskIds) };
  }

  @Get(":id")
  async getTask(@Param("id") id: string) {
    const repo = this.runtime.service.getRepository();
    const workspace = this.runtime.service.getWorkspace();
    const task = await repo.getTask(workspace.id, id);
    if (!task) {
      throw new NotFoundException(`Task not found: ${id.toUpperCase()}`);
    }

    const dependencies = await repo.getTaskDependencies(workspace.id, task.id);
    const node = await repo.getNodeBySlug(workspace.id, task.id.toLowerCase());
    const relPath = node?.relPath ?? `tasks/${task.id}.md`;

    let markdown: string | null = null;
    let frontmatter: Record<string, unknown> = node?.frontmatter ?? {};
    try {
      const absPath = await assertWithinVault(
        this.runtime.service.vaultPath,
        relPath
      );
      markdown = await readFile(absPath, "utf8");
      frontmatter = parseTaskDocument(markdown, relPath).frontmatter;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        markdown = null;
      } else {
        throw err;
      }
    }

    return {
      task,
      dependencies,
      relPath,
      markdown,
      frontmatter,
      scope: parseTaskScope(frontmatter),
      ...await this.runtime.service.getTaskActivity(task),
    };
  }

  @Get(":id/pull-requests/:linkId/status")
  async getTaskPullRequestSnapshot(@Param("id") id: string, @Param("linkId") linkId: string, @Query("refresh") refresh?: string) {
    if (!z.string().uuid().safeParse(linkId).success) throw new NotFoundException();
    const snapshot = await this.runtime.service.getPullRequestSnapshot(id, linkId, refresh === "1");
    if (!snapshot) throw new NotFoundException();
    return snapshot;
  }

  @Get(":id/pull-requests/:linkId")
  async getTaskPullRequest(@Param("id") id: string, @Param("linkId") linkId: string) {
    if (!z.string().uuid().safeParse(linkId).success) throw new NotFoundException();
    const details = await this.runtime.service.getPullRequestDetails(id, linkId);
    if (!details) throw new NotFoundException();
    return details;
  }

  @Get(":id/checkpoints/:checkpointId/remote")
  async verifyRemoteCommit(@Param("id") id: string, @Param("checkpointId") checkpointId: string) {
    if (!z.string().uuid().safeParse(checkpointId).success) throw new NotFoundException();
    const result = await this.runtime.service.verifyRemoteCommit(id, checkpointId);
    if (!result) throw new NotFoundException();
    return result;
  }

  @Post(":id/checkpoints/:checkpointId/remote")
  @HttpCode(HttpStatus.OK)
  @RequireRole("agent")
  async saveRemoteCommitCheck(@Param("id") id: string, @Param("checkpointId") checkpointId: string, @Req() req: Request & { principal?: AuthPrincipal }) {
    if (!z.string().uuid().safeParse(checkpointId).success) throw new NotFoundException();
    const result = await this.runtime.service.verifyRemoteCommit(id, checkpointId, true, req.principal?.subject ?? "dashboard");
    if (!result) throw new NotFoundException();
    return result;
  }

  @Get(":id/git-diff")
  async getTaskGitDiff(@Param("id") id: string) {
    const service = this.runtime.service;
    const task = await service.getRepository().getTask(service.getWorkspace().id, id);
    if (!task) throw new NotFoundException(`Task not found: ${id.toUpperCase()}`);
    const { diff } = await service.getTaskActivity(task, true);
    return diff ?? { patch: null, truncated: false };
  }

  @Post()
  async createTask(@Body() rawBody: unknown) {
    const body = CreateTaskBodySchema.parse(rawBody);
    const result = await this.runtime.service.createTask(body);
    this.events.emitEvent({
      type: "task.created",
      taskId: result.task.id,
      status: result.task.status,
      title: result.task.title,
    });
    return result;
  }

  @Post("claim")
  @HttpCode(HttpStatus.OK)
  async claimNextTask(@Body() rawBody: unknown) {
    const body = ClaimTaskBodySchema.parse(rawBody);
    const result = await this.runtime.service.claimNextTask({
      agentId: body.agentId,
      currentModel: body.currentModel,
      skills: body.skills,
      clusterSlug: body.cluster,
      taskId: body.taskId,
      worktree: body.worktree,
    });

    if (result.claimed && result.task) {
      this.events.emitEvent({
        type: "task.claimed",
        taskId: result.task.id,
        agentId: result.task.assignee ?? body.agentId ?? "unknown",
        model: result.task.resolvedModel,
      });
    }

    return result;
  }

  @Post(":id/handoff")
  @HttpCode(HttpStatus.OK)
  async handoffTask(
    @Param("id") id: string,
    @Body() rawBody: unknown,
    @Req() req: Request & { principal?: AuthPrincipal }
  ) {
    const body = HandoffTaskBodySchema.parse(rawBody);
    const result = await this.runtime.service.handoffTask({
      taskId: id,
      agentId: body.agentId,
      nextComplexity: body.nextComplexity,
      notes: body.notes,
      targetStatus: body.targetStatus,
      force: req.principal?.role === "admin",
    });

    this.events.emitEvent({
      type: "task.handed_off",
      taskId: result.task.id,
      agentId: body.agentId ?? "dashboard",
      status: result.task.status,
    });

    return result;
  }

  @Post(":id/complete")
  @HttpCode(HttpStatus.OK)
  async completeTask(
    @Param("id") id: string,
    @Body() rawBody: unknown,
    @Req() req: Request & { principal?: AuthPrincipal }
  ) {
    const body = CompleteTaskBodySchema.parse(rawBody);
    const result = await this.runtime.service.completeTask({
      taskId: id,
      agentId: body.agentId,
      resolvedModel: body.resolvedModel,
      evidence: body.evidence,
      force: req.principal?.role === "admin",
    });

    this.events.emitEvent({
      type: "task.completed",
      taskId: result.task.id,
      agentId: body.agentId ?? result.task.assignee ?? "dashboard",
      unlockedTaskIds: result.unlockedTaskIds,
    });

    for (const unlockedId of result.unlockedTaskIds) {
      this.events.emitEvent({
        type: "task.unlocked",
        taskId: unlockedId,
        unlockedBy: result.task.id,
      });
    }

    return result;
  }

  @Post(":id/renew-lease")
  @HttpCode(HttpStatus.OK)
  async renewLease(
    @Param("id") id: string,
    @Body() rawBody: unknown,
    @Req() req: Request & { principal?: AuthPrincipal }
  ) {
    const body = RenewLeaseBodySchema.parse(rawBody ?? {});
    const result = await this.runtime.service.renewTaskLease({
      taskId: id,
      agentId: body.agentId ?? req.principal?.subject,
    });
    return result;
  }

  @Post(":id/release-lock")
  @HttpCode(HttpStatus.OK)
  async releaseLock(@Param("id") id: string, @Body() rawBody: unknown) {
    const body = ReleaseLockBodySchema.parse(rawBody ?? {});
    const actorId = body.actorId ?? "dashboard";
    const task = await this.runtime.releaseTaskLock(id, actorId);

    this.events.emitEvent({
      type: "lock.released",
      taskId: task.id,
      actorId,
    });

    return { task };
  }

  @RequireRole("admin")
  @Delete(":id")
  @HttpCode(HttpStatus.OK)
  async deleteTask(
    @Param("id") id: string,
    @Req() req: Request & { principal?: AuthPrincipal }
  ) {
    const actorId = req.principal?.subject ?? "dashboard";
    const result = await this.runtime.service.deleteTask(id, actorId);
    this.events.emitEvent({
      type: "vault.deleted",
      relPath: result.relPath,
    });
    return { deleted: true, ...result };
  }
}
