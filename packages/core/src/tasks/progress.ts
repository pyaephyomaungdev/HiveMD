import { z } from "zod";
import type { RemoteCommitVerification } from "./remote-commit.js";

const commitSha = z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i);

export const TaskProgressSchema = z.object({
  stage: z.enum(["reading", "editing", "testing", "review", "blocked"]),
  summary: z.string().trim().min(1).max(800),
  next_step: z.string().trim().min(1).max(600),
  context: z.object({
    decisions: z.array(z.string().trim().min(1).max(280)).max(5).optional(),
    references: z.array(z.string().trim().min(1).max(240)).max(8).optional(),
    blocker: z.string().trim().min(1).max(400).optional(),
  }).optional().describe("Share decisions, vault note or repository paths, and blockers needed by the next agent."),
  tests: z.array(z.object({
    command: z.string().trim().min(1).max(240),
    exit_code: z.number().int().min(0).max(255),
    summary: z.string().trim().max(400).optional(),
    ran_at: z.string().datetime().optional().describe("Time the agent ran this test, if known; do not substitute the checkpoint time."),
  })).max(5).optional(),
  git: z.object({
    branch: z.string().trim().min(1).max(200).optional(),
    base_sha: commitSha.optional(),
    commit_sha: commitSha.optional(),
    published_branch: z.string().trim().min(1).max(200).optional().describe(
      "Branch in the project's shared remote. Include only after checking that the remote branch contains commit_sha and the next agent can access it."
    ),
    dirty: z.boolean().optional(),
    observed_at: z.string().datetime().optional().describe("Time the checkout state was inspected, if known."),
    changed_files: z.array(z.string().min(1).max(300)).max(40).optional(),
  }).optional(),
});

export const ReportProgressToolSchema = TaskProgressSchema.extend({
  task_id: z.string().trim().min(1).max(64),
  agent_id: z.string().trim().min(1).max(120).optional(),
  claimed_at: z.string().datetime().describe("Copy task.claimedAt from the successful claim or resume response."),
});

export const ResumeTaskToolSchema = z.object({
  task_id: z.string().trim().min(1).max(64),
  checkpoint_id: z.string().uuid().optional(),
  agent_id: z.string().trim().min(1).max(120).optional(),
  current_model: z.string().trim().min(1).max(200).optional(),
  previous_agent_stopped: z.boolean().optional().describe("Set true after confirming the previous agent stopped editing the local worktree."),
});

export type TaskProgress = z.infer<typeof TaskProgressSchema>;
export type ReportProgressInput = z.infer<typeof ReportProgressToolSchema>;
export type ResumeTaskInput = z.infer<typeof ResumeTaskToolSchema>;

export interface TaskCheckpoint extends TaskProgress {
  id: string;
  agentId: string;
  createdAt: string;
  remoteVerification?: RemoteCommitVerification & { checkedAt: string; checkedBy: string };
}

export interface TaskGitCommit {
  sha: string;
  subject: string;
  authoredAt?: string;
}

export interface TaskGitActivity {
  source: "local" | "reported";
  branch?: string;
  baseSha?: string;
  headSha?: string;
  dirty?: boolean;
  files: string[];
  commits: TaskGitCommit[];
  truncated?: boolean;
}

export interface TaskGitDiff {
  patch: string | null;
  truncated: boolean;
}

export function buildNextTaskPrompt(args: { current_model?: string; cluster?: string }): string {
  const claim = JSON.stringify({ current_model: args.current_model ?? "auto", cluster: args.cluster });
  return [
    `1. Call claim_next_task with ${claim}, or call resume_task when given a task and checkpoint. If the claim fails, report the reason and stop.`,
    "2. Use the returned worktree when available. For a shared branch, call verify_remote_commit and check the saved time; confirm your own repository access and local edits before changing files. Stay inside the task scope.",
    "3. Read the task and its one-hop context with get_task and get_graph_context.",
    "4. Renew the lease while working. Save report_progress after meaningful edits, test runs, or a blocker. Include tests[].ran_at and git.observed_at when known; never guess. Use the same agent_id and copy task.claimedAt to claimed_at.",
    "5. Share decisions, references and blockers in report_progress.context. Save checkpoints at milestones and before a handoff so another agent can resume.",
    "6. For a cross-machine handoff, report git.published_branch with commit_sha and dirty=false after verifying the commit is on a branch the next agent can fetch.",
    "7. If you open a GitHub pull request, save a final checkpoint and submit its URL with link_task_pull_request while you hold the lease. Stop when it moves to Review. For work without a PR, call complete_task when the workspace evidence is ready.",
  ].join("\n");
}
