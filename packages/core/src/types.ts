import { z } from "zod";
import { normalizeRepositoryName } from "./tasks/repository-name.js";

export const TaskStatusSchema = z.enum([
  "backlog",
  "ready",
  "claimed",
  "in_progress",
  "review",
  "done",
]);
export type TaskStatus = z.infer<typeof TaskStatusSchema>;

export const TaskComplexitySchema = z.enum(["low", "medium", "high"]);
export type TaskComplexity = z.infer<typeof TaskComplexitySchema>;

export const NodeTypeSchema = z.enum([
  "task",
  "knowledge",
  "cluster",
  "log",
  "phantom",
]);
export type NodeType = z.infer<typeof NodeTypeSchema>;

export const EdgeTypeSchema = z.enum([
  "wikilink",
  "cluster",
  "depends_on",
  "related_doc",
]);
export type EdgeType = z.infer<typeof EdgeTypeSchema>;

export const EvidenceRequirementSchema = z.enum(["git_commit", "test_output"]);
export type EvidenceRequirement = z.infer<typeof EvidenceRequirementSchema>;

export const TaskFrontmatterSchema = z
  .object({
    id: z.string().min(1),
    title: z.string().min(1),
    status: TaskStatusSchema.default("backlog"),
    complexity: TaskComplexitySchema.default("medium"),
    preferred_model: z.string().nullable().optional().default(null),
    cluster: z.string().nullable().optional().default(null),
    depends_on: z.array(z.string()).optional().default([]),
    related_docs: z.array(z.string()).optional().default([]),
    assignee: z.string().nullable().optional().default(null),
    resolved_model: z.string().nullable().optional().default(null),
    evidence_required: z
      .array(EvidenceRequirementSchema)
      .optional()
      .default(["git_commit", "test_output"]),
  })
  .passthrough();

export type TaskFrontmatter = z.infer<typeof TaskFrontmatterSchema>;

export const HivemdConfigSchema = z.object({
  version: z.number().int().positive().default(1),
  lease_ttl_minutes: z.number().int().positive().default(30),
  /** Give every claimed task its own git worktree under .hivemd/worktrees/. */
  use_worktrees: z.boolean().default(false),
  /** The one code repository this vault works on: `owner/name` or `host/owner/name`. */
  repository: z
    .string()
    .refine((value) => normalizeRepositoryName(value) !== undefined, "Use owner/name or host/owner/name")
    .optional(),
  default_evidence: z
    .array(EvidenceRequirementSchema)
    .default(["git_commit", "test_output"]),
  model_tiers: z
    .object({
      low_max_input_per_m: z.number().nonnegative().default(1.0),
      medium_max_input_per_m: z.number().nonnegative().default(5.0),
    })
    .default({
      low_max_input_per_m: 1.0,
      medium_max_input_per_m: 5.0,
    }),
});
export type HivemdConfig = z.infer<typeof HivemdConfigSchema>;

export const GitEvidenceSchema = z.object({
  commitSha: z.string().regex(/^[0-9a-f]{7,40}$/i, "Invalid git commit SHA"),
  subject: z.string().optional(),
  author: z.string().optional(),
  timestamp: z.string().optional(),
  filesChanged: z.number().int().nonnegative().optional(),
});
export type GitEvidence = z.infer<typeof GitEvidenceSchema>;

export const TestEvidenceSchema = z.object({
  command: z.string().min(1),
  exitCode: z.number().int(),
  summary: z.string().min(1),
  passedCount: z.number().int().nonnegative().optional(),
  failedCount: z.number().int().nonnegative().optional(),
});
export type TestEvidence = z.infer<typeof TestEvidenceSchema>;

export const EvidencePayloadSchema = z.object({
  git_commit: GitEvidenceSchema.optional(),
  test_output: TestEvidenceSchema.optional(),
  notes: z.string().optional(),
  verifiedAt: z.string().optional(),
});
export type EvidencePayload = z.infer<typeof EvidencePayloadSchema>;

export interface ParsedWikilink {
  raw: string;
  target: string;
  targetSlug: string;
  heading?: string;
  alias?: string;
  contextSnippet: string;
}

export interface ParsedMarkdownDocument {
  relPath: string;
  slug: string;
  nodeType: Exclude<NodeType, "phantom">;
  title: string;
  frontmatter: Record<string, unknown>;
  body: string;
  contentHash: string;
  wordCount: number;
  wikilinks: ParsedWikilink[];
}

export interface ParsedTaskDocument extends ParsedMarkdownDocument {
  nodeType: "task";
  task: TaskFrontmatter;
  extraFrontmatter: Record<string, unknown>;
}

export interface SubgraphNode {
  id: string;
  slug: string;
  relPath: string;
  nodeType: NodeType;
  title: string;
  depth: number;
}

export interface SubgraphEdge {
  sourceNodeId: string;
  targetNodeId: string;
  edgeType: EdgeType;
  contextSnippet: string | null;
}

export interface SubgraphResult {
  rootNodeId: string;
  depth: number;
  nodes: SubgraphNode[];
  edges: SubgraphEdge[];
}
