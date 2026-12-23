import { z } from "zod";
import { LinkTaskPullRequestSchema } from "../tasks/pull-request.js";
import { ReportProgressToolSchema, ResumeTaskToolSchema } from "../tasks/progress.js";
import {
  EvidencePayloadSchema,
  EvidenceRequirementSchema,
  TaskComplexitySchema,
  TaskStatusSchema,
} from "../types.js";

/**
 * Name, description and input schema of every HiveMD MCP tool. The local
 * server (`packages/mcp-server`) and the Cloudflare Worker (`apps/worker`)
 * both register from this list and add only their own handlers.
 */
export const MCP_TOOLS = {
  claim_next_task: {
    description:
      "Atomically claim the highest-priority ready task matching the agent's model tier (or pass current_model=\"auto\" to auto-select the best tier model) and optional cluster filter. Tasks whose `scope` paths overlap a task another agent holds are skipped (path lock).",
    inputSchema: {
      task_id: z.string().trim().min(1).optional(),
      agent_id: z.string().min(1).optional(),
      current_model: z.string().min(1).optional(),
      skills: z.array(z.string()).optional(),
      cluster: z.string().optional(),
    },
  },
  get_graph_context: {
    description:
      "Retrieve 1-hop or 2-hop [[wikilink]] cluster, dependency, and knowledge docs connected to a task.",
    inputSchema: {
      task_id: z.string().min(1),
      depth: z.union([z.literal(1), z.literal(2)]).optional(),
      max_nodes: z.number().int().positive().max(100).optional(),
      max_chars: z.number().int().positive().max(100000).optional(),
    },
  },
  create_task: {
    description:
      "Create a new Markdown task card in the HiveMD vault and sync its dependencies and cluster links.",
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
  handoff_task: {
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
  complete_task: {
    description:
      "Validate required Git commit and test output evidence, fill ## Evidence, mark task done, and unlock dependent backlog tasks.",
    inputSchema: {
      task_id: z.string().min(1),
      agent_id: z.string().min(1).optional(),
      resolved_model: z.string().nullable().optional(),
      evidence: EvidencePayloadSchema,
    },
  },
  list_tasks: {
    description:
      "List tasks in the HiveMD board (after reaping any expired leases) with optional status, complexity, cluster, or assignee filters.",
    inputSchema: {
      status: TaskStatusSchema.optional(),
      complexity: TaskComplexitySchema.optional(),
      cluster: z.string().min(1).optional(),
      assignee: z.string().min(1).optional(),
    },
  },
  release_task_lock: {
    description:
      "Release an active claimed/in-progress task lock back to ready and clear its Markdown assignee.",
    inputSchema: {
      task_id: z.string().min(1),
      agent_id: z.string().min(1).optional(),
    },
  },
  get_task: {
    description:
      "Read a single task by id (e.g. TASK-001): structured fields (status, assignee, lease, complexity, resolved model), Markdown, checkpoints, and linked GitHub pull requests.",
    inputSchema: { task_id: z.string().min(1) },
  },
  report_progress: {
    description:
      "Save a durable checkpoint without releasing the lease. Report finished work, the next step, and test outcomes. Use task.claimedAt and the same agent_id from your current claim. Include your checkout's branch, commit and dirty state when available.",
    inputSchema: ReportProgressToolSchema.shape,
  },
  link_task_pull_request: {
    description:
      "Attach an open GitHub pull request and hand the task off to Review. Use the active claim timestamp and agent ID. Set move_to_review=false for a reference link.",
    inputSchema: LinkTaskPullRequestSchema.shape,
  },
  get_task_pull_request: {
    description:
      "Read GitHub status, CI checks and changed files for a pull request already linked to a task. Get its link ID from get_task.",
    inputSchema: {
      task_id: z.string().trim().min(1).max(64),
      link_id: z.string().uuid(),
    },
    annotations: { readOnlyHint: true },
  },
  verify_remote_commit: {
    description:
      "Check whether a checkpoint commit is on its shared GitHub branch and save the result and check time for the next agent. Repository access is checked by HiveMD, not by the next agent's machine.",
    inputSchema: {
      task_id: z.string().trim().min(1).max(64),
      checkpoint_id: z.string().uuid(),
    },
  },
  resume_task: {
    description:
      "Claim a specific task and read its saved checkpoint. Review the returned next_step and verify the checkpoint commit or local edits in Git before editing.",
    inputSchema: ResumeTaskToolSchema.shape,
  },
  renew_lease: {
    description:
      "Heartbeat: extend the lease on a claimed/in-progress task you hold so it is not reaped and handed to another agent. Fails if the task is not held by agent_id or the lease already expired.",
    inputSchema: {
      task_id: z.string().min(1),
      agent_id: z.string().min(1).optional(),
    },
  },
  recommend_model: {
    description:
      "Recommend the model tier/model for a task (by task_id) or a given complexity, and whether current_model is allowed to claim it. Read-only.",
    inputSchema: {
      task_id: z.string().min(1).optional(),
      complexity: TaskComplexitySchema.optional(),
      current_model: z.string().min(1).optional(),
    },
  },
  list_vault_tree: {
    description: "List all folders and Markdown notes in the HiveMD vault.",
    inputSchema: {},
  },
  search_vault_notes: {
    description:
      "Search across all Markdown note contents, titles, and paths in the HiveMD vault.",
    inputSchema: { query: z.string().min(1) },
  },
  read_vault_note: {
    description:
      "Read a Markdown note from the HiveMD vault by relative path (e.g. knowledge/auth-schema.md) or slug (e.g. auth-schema).",
    inputSchema: { path_or_slug: z.string().min(1) },
  },
  write_vault_note: {
    description:
      "Create or update a knowledge/ or clusters/ Markdown note in the HiveMD vault and sync [[wikilinks]]. Direct writes to tasks/ are blocked.",
    inputSchema: {
      rel_path: z.string().min(1),
      content: z.string(),
      agent_id: z.string().min(1).optional(),
    },
  },
};

export type McpToolName = keyof typeof MCP_TOOLS;
