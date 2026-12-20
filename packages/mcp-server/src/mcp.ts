import {
  McpServer,
  ResourceTemplate,
} from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  EvidenceGateError,
  EvidencePayloadSchema,
  EvidenceRequirementSchema,
  buildNextTaskPrompt,
  LinkTaskPullRequestSchema,
  ReportProgressToolSchema,
  ResumeTaskToolSchema,
  TaskComplexitySchema,
  TaskStatusSchema,
} from "@hivemark/core";
import type { HivemarkService } from "./service.js";
import { resolveCurrentVersion } from "./version.js";

export type HivemarkMcpMutationEvent =
  | { type: "task.created"; taskId: string; status: string; title: string }
  | { type: "task.claimed"; taskId: string; agentId: string; model: string | null }
  | { type: "task.progress" | "task.pull_request_linked"; taskId: string; agentId: string }
  | { type: "task.handed_off"; taskId: string; agentId: string; status: string }
  | { type: "task.completed"; taskId: string; agentId: string; unlockedTaskIds: string[] }
  | { type: "task.unlocked"; taskId: string; unlockedBy: string }
  | { type: "lock.released"; taskId: string; actorId: string }
  | { type: "lease.renewed"; taskId: string; agentId: string; leaseExpiresAt: string | null }
  | { type: "vault.synced"; relPath: string };

export interface HivemarkMcpServerOptions {
  onMutation?: (event: HivemarkMcpMutationEvent) => void;
  readOnly?: boolean;
}

function toJsonText(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
  };
}

function toErrorResult(error: unknown) {
  if (error instanceof EvidenceGateError) {
    return {
      isError: true,
      content: [
        {
          type: "text" as const,
          text: JSON.stringify(
            {
              error: error.name,
              message: error.message,
              failures: error.failures,
            },
            null,
            2
          ),
        },
      ],
    };
  }

  const err = error instanceof Error ? error : new Error(String(error));
  return {
    isError: true,
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(
          {
            error: err.name,
            message: err.message,
          },
          null,
          2
        ),
      },
    ],
  };
}

export function createHivemarkMcpServer(
  service: HivemarkService,
  options?: HivemarkMcpServerOptions
): McpServer {
  const server = new McpServer({
    name: "hivemd",
    version: resolveCurrentVersion(),
  });

  const assertWritable = () => {
    if (options?.readOnly) {
      throw new Error("Forbidden: viewer tokens have read-only MCP access.");
    }
  };

  server.registerTool(
    "claim_next_task",
    {
      description:
        "Atomically claim the highest-priority ready task matching the agent's model tier (or pass current_model=\"auto\" to auto-select the best tier model) and optional cluster filter. Tasks whose `scope` paths overlap a task another agent holds are skipped (path lock). When worktrees are enabled the result includes `worktree.path`: do all edits, tests and commits inside that directory.",
      inputSchema: {
        task_id: z.string().trim().min(1).optional(),
        agent_id: z.string().min(1).optional(),
        current_model: z.string().min(1).optional(),
        skills: z.array(z.string()).optional(),
        cluster: z.string().optional(),
        worktree: z
          .boolean()
          .optional()
          .describe(
            "Create an isolated git worktree (branch hivemd/<task-id>) for this task. Defaults to use_worktrees in .hivemark config."
          ),
      },
    },
    async (args) => {
      try {
        assertWritable();
        const result = await service.claimNextTask({
          taskId: args.task_id,
          agentId: args.agent_id,
          currentModel: args.current_model ?? "auto",
          skills: args.skills,
          clusterSlug: args.cluster,
          worktree: args.worktree,
        });
        if (result.claimed && result.task) {
          options?.onMutation?.({
            type: "task.claimed",
            taskId: result.task.id,
            agentId: result.task.assignee ?? args.agent_id ?? service.defaultAgentId,
            model: result.task.resolvedModel ?? null,
          });
        }
        return toJsonText(result);
      } catch (error) {
        return toErrorResult(error);
      }
    }
  );

  server.registerTool(
    "get_graph_context",
    {
      description:
        "Retrieve 1-hop or 2-hop [[wikilink]] cluster, dependency, and knowledge docs connected to a task.",
      inputSchema: {
        task_id: z.string().min(1),
        depth: z.union([z.literal(1), z.literal(2)]).optional(),
        max_nodes: z.number().int().positive().max(100).optional(),
        max_chars: z.number().int().positive().max(100000).optional(),
      },
    },
    async (args) => {
      try {
        const result = await service.getGraphContext({
          taskId: args.task_id,
          depth: args.depth ?? 1,
          maxNodes: args.max_nodes,
          maxChars: args.max_chars,
        });
        return toJsonText(result);
      } catch (error) {
        return toErrorResult(error);
      }
    }
  );

  server.registerTool(
    "create_task",
    {
      description:
        "Create a new Markdown task card in the HiveMD Markdown vault and sync its dependencies and cluster links.",
      inputSchema: {
        title: z.string().min(1),
        objective: z.string().min(1),
        complexity: TaskComplexitySchema.optional(),
        cluster: z.string().nullable().optional(),
        depends_on: z.array(z.string()).optional(),
        related_docs: z.array(z.string()).optional(),
        evidence_required: z.array(EvidenceRequirementSchema).optional(),
        preferred_model: z.string().nullable().optional(),
        agent_id: z.string().optional(),
        scope: z
          .array(z.string().min(1))
          .max(50)
          .optional()
          .describe(
            "Repo paths or globs this task will modify (e.g. [\"apps/web/**\"]). While the task is claimed, no other task with an overlapping scope can be claimed."
          ),
      },
    },
    async (args) => {
      try {
        assertWritable();
        const result = await service.createTask({
          scope: args.scope,
          title: args.title,
          objective: args.objective,
          complexity: args.complexity,
          cluster: args.cluster,
          dependsOn: args.depends_on,
          relatedDocs: args.related_docs,
          evidenceRequired: args.evidence_required,
          preferredModel: args.preferred_model,
          agentId: args.agent_id,
        });
        options?.onMutation?.({
          type: "task.created",
          taskId: result.task.id,
          status: result.task.status,
          title: result.task.title,
        });
        return toJsonText(result);
      } catch (error) {
        return toErrorResult(error);
      }
    }
  );

  server.registerTool(
    "handoff_task",
    {
      description:
        "Release a claimed task lock and record agent handoff notes (with optional complexity adjustment) for the next agent.",
      inputSchema: {
        task_id: z.string().min(1),
        agent_id: z.string().min(1).optional(),
        next_complexity: TaskComplexitySchema.optional(),
        notes: z.string().min(1),
        target_status: z.enum(["ready", "review"]).optional(),
      },
    },
    async (args) => {
      try {
        assertWritable();
        const result = await service.handoffTask({
          taskId: args.task_id,
          agentId: args.agent_id,
          nextComplexity: args.next_complexity,
          notes: args.notes,
          targetStatus: args.target_status,
        });
        options?.onMutation?.({
          type: "task.handed_off",
          taskId: result.task.id,
          agentId: args.agent_id ?? service.defaultAgentId,
          status: result.task.status,
        });
        return toJsonText(result);
      } catch (error) {
        return toErrorResult(error);
      }
    }
  );

  server.registerTool(
    "complete_task",
    {
      description:
        "Validate required Git commit and test output evidence, fill ## Evidence, mark task done, and unlock dependent backlog tasks.",
      inputSchema: {
        task_id: z.string().min(1),
        agent_id: z.string().min(1).optional(),
        resolved_model: z.string().nullable().optional(),
        evidence: EvidencePayloadSchema,
      },
    },
    async (args) => {
      try {
        assertWritable();
        const result = await service.completeTask({
          taskId: args.task_id,
          agentId: args.agent_id,
          resolvedModel: args.resolved_model,
          evidence: args.evidence,
        });
        options?.onMutation?.({
          type: "task.completed",
          taskId: result.task.id,
          agentId: args.agent_id ?? service.defaultAgentId,
          unlockedTaskIds: result.unlockedTaskIds,
        });
        for (const unlockedId of result.unlockedTaskIds) {
          options?.onMutation?.({
            type: "task.unlocked",
            taskId: unlockedId,
            unlockedBy: result.task.id,
          });
        }
        return toJsonText(result);
      } catch (error) {
        return toErrorResult(error);
      }
    }
  );

  server.registerTool(
    "list_tasks",
    {
      description:
        "List tasks in the HiveMD board (after reaping any expired leases) with optional status, complexity, cluster, or assignee filters.",
      inputSchema: {
        status: TaskStatusSchema.optional(),
        complexity: TaskComplexitySchema.optional(),
        cluster: z.string().min(1).optional(),
        assignee: z.string().min(1).optional(),
      },
    },
    async (args) => {
      try {
        const tasks = await service.listTasks({
          status: args.status,
          complexity: args.complexity,
          clusterSlug: args.cluster,
          assignee: args.assignee,
        });
        return toJsonText({ tasks });
      } catch (error) {
        return toErrorResult(error);
      }
    }
  );

  server.registerTool(
    "release_task_lock",
    {
      description:
        "Release an active claimed/in-progress task lock back to ready and clear its Markdown assignee.",
      inputSchema: {
        task_id: z.string().min(1),
        agent_id: z.string().min(1).optional(),
      },
    },
    async (args) => {
      try {
        assertWritable();
        const result = await service.releaseTaskLock(
          args.task_id,
          args.agent_id
        );
        options?.onMutation?.({
          type: "lock.released",
          taskId: result.task.id,
          actorId: args.agent_id ?? service.defaultAgentId,
        });
        return toJsonText(result);
      } catch (error) {
        return toErrorResult(error);
      }
    }
  );

  server.registerTool(
    "get_task",
    {
      description:
        "Read a single task by id (e.g. TASK-001): structured fields (status, assignee, lease, complexity, resolved model), Markdown, checkpoints, and linked GitHub pull requests.",
      inputSchema: {
        task_id: z.string().min(1),
      },
    },
    async (args) => {
      try {
        return toJsonText(await service.getTask(args.task_id));
      } catch (error) {
        return toErrorResult(error);
      }
    }
  );

  server.registerTool(
    "report_progress",
    {
      description: "Save a durable checkpoint without releasing the lease. Report finished work, the next step, and test outcomes. Use task.claimedAt and the same agent_id from your current claim.",
      inputSchema: ReportProgressToolSchema.shape,
    },
    async (args) => {
      try {
        assertWritable();
        const checkpoint = await service.reportProgress(args);
        options?.onMutation?.({ type: "task.progress", taskId: args.task_id.toUpperCase(), agentId: checkpoint.agentId });
        return toJsonText({ checkpoint });
      } catch (error) {
        return toErrorResult(error);
      }
    }
  );

  server.registerTool(
    "link_task_pull_request",
    {
      description: "Attach an open GitHub pull request and hand the task off to Review. Use the active claim timestamp and agent ID. Set move_to_review=false for a reference link.",
      inputSchema: LinkTaskPullRequestSchema.shape,
    },
    async (args) => {
      try {
        assertWritable();
        const result = await service.linkPullRequest(args);
        const { pullRequest } = result;
        options?.onMutation?.({
          type: "task.pull_request_linked", taskId: args.task_id.toUpperCase(), agentId: pullRequest.agentId,
        });
        return toJsonText(result);
      } catch (error) {
        return toErrorResult(error);
      }
    }
  );

  server.registerTool(
    "get_task_pull_request",
    {
      description: "Read GitHub status, CI checks and changed files for a pull request already linked to a task. Get its link ID from get_task.",
      inputSchema: { task_id: z.string().trim().min(1).max(64), link_id: z.string().uuid() },
      annotations: { readOnlyHint: true },
    },
    async (args) => {
      try {
        const details = await service.getPullRequestDetails(args.task_id, args.link_id);
        if (!details) throw new Error("Pull request link not found for this task.");
        return toJsonText(details);
      } catch (error) {
        return toErrorResult(error);
      }
    }
  );

  server.registerTool(
    "verify_remote_commit",
    {
      description: "Check whether a checkpoint commit is on its shared GitHub branch and save the result and check time for the next agent. Repository access is checked by HiveMD, not by the next agent's machine.",
      inputSchema: { task_id: z.string().trim().min(1).max(64), checkpoint_id: z.string().uuid() },
    },
    async (args) => {
      try {
        assertWritable();
        const result = await service.verifyRemoteCommit(args.task_id, args.checkpoint_id, true, service.defaultAgentId);
        if (!result) throw new Error("Checkpoint not found for this task.");
        return toJsonText(result);
      } catch (error) { return toErrorResult(error); }
    }
  );

  server.registerTool(
    "resume_task",
    {
      description: "Claim a specific task and read its saved checkpoint. Stop the previous agent before reusing its local worktree. Review the returned next_step and Git state before editing.",
      inputSchema: ResumeTaskToolSchema.shape,
    },
    async (args) => {
      try {
        assertWritable();
        const result = await service.resumeTask(args);
        if (result.claimed && "task" in result && result.task) {
          options?.onMutation?.({
            type: "task.claimed",
            taskId: result.task.id,
            agentId: result.task.assignee ?? service.defaultAgentId,
            model: result.task.resolvedModel,
          });
        }
        return toJsonText(result);
      } catch (error) {
        return toErrorResult(error);
      }
    }
  );

  server.registerTool(
    "renew_lease",
    {
      description:
        "Heartbeat: extend the lease on a claimed/in-progress task you hold so it is not reaped and handed to another agent. Fails if the task is not held by agent_id or the lease already expired.",
      inputSchema: {
        task_id: z.string().min(1),
        agent_id: z.string().min(1).optional(),
      },
    },
    async (args) => {
      try {
        assertWritable();
        const result = await service.renewTaskLease({
          taskId: args.task_id,
          agentId: args.agent_id,
        });
        options?.onMutation?.({
          type: "lease.renewed",
          taskId: result.task.id,
          agentId: result.task.assignee ?? args.agent_id ?? "unknown",
          leaseExpiresAt: result.leaseExpiresAt,
        });
        return toJsonText(result);
      } catch (error) {
        return toErrorResult(error);
      }
    }
  );

  server.registerTool(
    "recommend_model",
    {
      description:
        "Recommend the model tier/model for a task (by task_id) or a given complexity, and whether current_model is allowed to claim it. Read-only.",
      inputSchema: {
        task_id: z.string().min(1).optional(),
        complexity: TaskComplexitySchema.optional(),
        current_model: z.string().min(1).optional(),
      },
    },
    async (args) => {
      try {
        return toJsonText(
          await service.recommendModel({
            taskId: args.task_id,
            complexity: args.complexity,
            currentModel: args.current_model,
          })
        );
      } catch (error) {
        return toErrorResult(error);
      }
    }
  );

  server.registerTool(
    "list_vault_tree",
    {
      description:
        "List all folders and Markdown notes inside the built-in HiveMD vault.",
      inputSchema: {},
    },
    async () => {
      try {
        const tree = await service.listVaultTree();
        return toJsonText({ tree });
      } catch (error) {
        return toErrorResult(error);
      }
    }
  );

  server.registerTool(
    "search_vault_notes",
    {
      description:
        "Search across all Markdown note contents, titles, and paths in the built-in HiveMD vault.",
      inputSchema: {
        query: z.string().min(1),
      },
    },
    async (args) => {
      try {
        const results = await service.searchVaultContent(args.query);
        return toJsonText({ query: args.query, results });
      } catch (error) {
        return toErrorResult(error);
      }
    }
  );

  server.registerTool(
    "read_vault_note",
    {
      description:
        "Read a Markdown note from the built-in HiveMD vault by relative path (e.g. knowledge/auth-schema.md) or slug (e.g. auth-schema).",
      inputSchema: {
        path_or_slug: z.string().min(1),
      },
    },
    async (args) => {
      try {
        const note = await service.readVaultNoteByPathOrSlug(args.path_or_slug);
        return toJsonText(note);
      } catch (error) {
        return toErrorResult(error);
      }
    }
  );

  server.registerTool(
    "write_vault_note",
    {
      description:
        "Create or update a knowledge/ or clusters/ Markdown note in the built-in HiveMD vault and sync [[wikilinks]]. Direct writes to tasks/ are blocked.",
      inputSchema: {
        rel_path: z.string().min(1),
        content: z.string(),
        agent_id: z.string().min(1).optional(),
      },
    },
    async (args) => {
      try {
        assertWritable();
        const result = await service.writeAgentVaultNote({
          relPath: args.rel_path,
          content: args.content,
          agentId: args.agent_id,
        });
        options?.onMutation?.({
          type: "vault.synced",
          relPath: result.relPath,
        });
        return toJsonText(result);
      } catch (error) {
        return toErrorResult(error);
      }
    }
  );

  server.registerResource(
    "board-summary",
    "hivemark://board/summary",
    {
      title: "HiveMD Task Board Summary",
      description: "Live counts and tasks across the local HiveMD vault.",
      mimeType: "application/json",
    },
    async (uri) => {
      const summary = await service.getBoardSummary();
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify(summary, null, 2),
          },
        ],
      };
    }
  );

  server.registerResource(
    "model-catalog",
    "hivemark://models/catalog",
    {
      title: "HiveMD Model Auto-Tier Catalog",
      description: "Synced model pricing and Tier 1/2/3 classifications.",
      mimeType: "application/json",
    },
    async (uri) => {
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify(service.getCatalog(), null, 2),
          },
        ],
      };
    }
  );

  server.registerResource(
    "vault-note",
    new ResourceTemplate("hivemark://vault/note/{slug}", {
      list: async () => {
        const nodes = await service
          .getRepository()
          .listNodes(service.getWorkspace().id);
        return {
          resources: nodes
            .filter((n) => n.nodeType !== "phantom")
            .map((n) => ({
              uri: `hivemark://vault/note/${n.slug}`,
              name: n.title,
              mimeType: "text/markdown",
            })),
        };
      },
    }),
    {
      title: "HiveMD Vault Note",
      description: "Read any Markdown note in the HiveMD vault by slug.",
      mimeType: "text/markdown",
    },
    async (uri, variables) => {
      const slug = String(variables.slug ?? "");
      const note = await service.readVaultNoteByPathOrSlug(slug);
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "text/markdown",
            text: note.content,
          },
        ],
      };
    }
  );

  server.registerPrompt(
    "next-task",
    {
      title: "HiveMD /next-hivemd Task Workflow",
      description:
        "Claim or resume a task, save checkpoints, and complete it with evidence.",
      argsSchema: {
        current_model: z.string().min(1).optional(),
        cluster: z.string().optional(),
      },
    },
    (args) => ({
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text: buildNextTaskPrompt(args),
          },
        },
      ],
    })
  );

  return server;
}
