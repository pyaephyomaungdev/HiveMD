import type {
  AgentLogItem,
  GraphEdgeItem,
  GraphNodeItem,
  ModelItem,
  TaskItem,
  VaultTreeEntry,
} from "./types";

const now = Date.now();
const leaseFuture = new Date(now + 24 * 60_000).toISOString();
const claimedAt = new Date(now - 6 * 60_000).toISOString();

export const SAMPLE_NODES: GraphNodeItem[] = [
  {
    id: "node-cluster-auth",
    workspaceId: "ws-local",
    slug: "module-auth",
    relPath: "clusters/module-auth.md",
    nodeType: "cluster",
    title: "Authentication & Localization Module",
    contentHash: "c1",
    wordCount: 42,
  },
  {
    id: "node-auth-schema",
    workspaceId: "ws-local",
    slug: "auth-schema",
    relPath: "knowledge/auth-schema.md",
    nodeType: "knowledge",
    title: "Authentication Schema & Error Codes",
    contentHash: "k1",
    wordCount: 38,
  },
  {
    id: "node-i18n-guide",
    workspaceId: "ws-local",
    slug: "i18n-guide",
    relPath: "knowledge/i18n-guide.md",
    nodeType: "knowledge",
    title: "Internationalization (i18n) JSON Guide",
    contentHash: "k2",
    wordCount: 32,
  },
  {
    id: "node-task-040",
    workspaceId: "ws-local",
    slug: "task-040",
    relPath: "tasks/TASK-040.md",
    nodeType: "task",
    title: "Define canonical auth validation error keys",
    contentHash: "t40",
    wordCount: 48,
  },
  {
    id: "node-task-042",
    workspaceId: "ws-local",
    slug: "task-042",
    relPath: "tasks/TASK-042.md",
    nodeType: "task",
    title: "Move login validation messages to i18n JSON",
    contentHash: "t42",
    wordCount: 54,
  },
  {
    id: "node-task-043",
    workspaceId: "ws-local",
    slug: "task-043",
    relPath: "tasks/TASK-043.md",
    nodeType: "task",
    title: "Add E2E locale switch test for login validation",
    contentHash: "t43",
    wordCount: 36,
  },
  {
    id: "node-task-044",
    workspaceId: "ws-local",
    slug: "task-044",
    relPath: "tasks/TASK-044.md",
    nodeType: "task",
    title: "Harden Clerk JWT session refresh edge cases",
    contentHash: "t44",
    wordCount: 40,
  },
];

export const SAMPLE_EDGES: GraphEdgeItem[] = [
  {
    id: "e1",
    sourceNodeId: "node-task-040",
    targetNodeId: "node-cluster-auth",
    edgeType: "cluster",
    contextSnippet: "[[module-auth]]",
  },
  {
    id: "e2",
    sourceNodeId: "node-task-040",
    targetNodeId: "node-auth-schema",
    edgeType: "related_doc",
    contextSnippet: "[[auth-schema]]",
  },
  {
    id: "e3",
    sourceNodeId: "node-task-042",
    targetNodeId: "node-cluster-auth",
    edgeType: "cluster",
    contextSnippet: "[[module-auth]]",
  },
  {
    id: "e4",
    sourceNodeId: "node-task-042",
    targetNodeId: "node-task-040",
    edgeType: "depends_on",
    contextSnippet: "[[TASK-040]]",
  },
  {
    id: "e5",
    sourceNodeId: "node-task-042",
    targetNodeId: "node-auth-schema",
    edgeType: "related_doc",
    contextSnippet: "[[auth-schema]]",
  },
  {
    id: "e6",
    sourceNodeId: "node-task-042",
    targetNodeId: "node-i18n-guide",
    edgeType: "related_doc",
    contextSnippet: "[[i18n-guide]]",
  },
  {
    id: "e7",
    sourceNodeId: "node-task-043",
    targetNodeId: "node-task-042",
    edgeType: "depends_on",
    contextSnippet: "[[TASK-042]]",
  },
  {
    id: "e8",
    sourceNodeId: "node-task-043",
    targetNodeId: "node-cluster-auth",
    edgeType: "cluster",
    contextSnippet: "[[module-auth]]",
  },
  {
    id: "e9",
    sourceNodeId: "node-task-044",
    targetNodeId: "node-cluster-auth",
    edgeType: "cluster",
    contextSnippet: "[[module-auth]]",
  },
  {
    id: "e10",
    sourceNodeId: "node-task-044",
    targetNodeId: "node-auth-schema",
    edgeType: "related_doc",
    contextSnippet: "[[auth-schema]]",
  },
];

export const SAMPLE_TASKS: TaskItem[] = [
  {
    id: "TASK-040",
    workspaceId: "ws-local",
    nodeId: "node-task-040",
    title: "Define canonical auth validation error keys",
    status: "done",
    complexity: "medium",
    preferredModel: null,
    resolvedModel: "google/gemini-2.5-pro",
    clusterSlug: "module-auth",
    assignee: "antigravity",
    claimedAt: null,
    leaseExpiresAt: null,
    evidenceRequired: ["git_commit", "test_output"],
    evidence: {
      git_commit: {
        commitSha: "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0",
        subject: "feat(auth): define canonical error codes",
        filesChanged: 3,
      },
      test_output: {
        command: "pnpm test",
        exitCode: 0,
        summary: "12 passed (12)",
        passedCount: 12,
      },
      verifiedAt: new Date(now - 5400_000).toISOString(),
    },
    version: 3,
    createdAt: new Date(now - 7200_000).toISOString(),
    updatedAt: new Date(now - 5400_000).toISOString(),
  },
  {
    id: "TASK-042",
    workspaceId: "ws-local",
    nodeId: "node-task-042",
    title: "Move login validation messages to i18n JSON",
    status: "ready",
    complexity: "low",
    preferredModel: null,
    resolvedModel: null,
    clusterSlug: "module-auth",
    assignee: null,
    claimedAt: null,
    leaseExpiresAt: null,
    evidenceRequired: ["git_commit", "test_output"],
    evidence: null,
    version: 1,
    createdAt: new Date(now - 3600_000).toISOString(),
    updatedAt: new Date(now - 3600_000).toISOString(),
  },
  {
    id: "TASK-043",
    workspaceId: "ws-local",
    nodeId: "node-task-043",
    title: "Add E2E locale switch test for login validation",
    status: "backlog",
    complexity: "medium",
    preferredModel: null,
    resolvedModel: null,
    clusterSlug: "module-auth",
    assignee: null,
    claimedAt: null,
    leaseExpiresAt: null,
    evidenceRequired: ["git_commit", "test_output"],
    evidence: null,
    version: 1,
    createdAt: new Date(now - 1800_000).toISOString(),
    updatedAt: new Date(now - 1800_000).toISOString(),
  },
  {
    id: "TASK-044",
    workspaceId: "ws-local",
    nodeId: "node-task-044",
    title: "Harden Clerk JWT session refresh edge cases",
    status: "claimed",
    complexity: "high",
    preferredModel: "gemini-4-hydrogen",
    resolvedModel: "anthropic/claude-opus-4",
    clusterSlug: "module-auth",
    assignee: "claude-code",
    claimedAt,
    leaseExpiresAt: leaseFuture,
    evidenceRequired: ["git_commit", "test_output"],
    evidence: null,
    version: 2,
    createdAt: new Date(now - 1200_000).toISOString(),
    updatedAt: claimedAt,
  },
];

export const SAMPLE_DEPENDENCIES: Record<string, string[]> = {
  "TASK-040": [],
  "TASK-042": ["TASK-040"],
  "TASK-043": ["TASK-042"],
  "TASK-044": [],
};

export const SAMPLE_SCOPES: Record<string, string[]> = {
  "TASK-042": ["apps/web/src/i18n/**", "apps/web/src/pages/LoginPage.tsx"],
  "TASK-043": ["apps/web/src/i18n/my.json"],
};

export const SAMPLE_MARKDOWN_BY_SLUG: Record<string, string> = {
  "module-auth": `# Authentication & Localization Module

Cluster hub coordinating authentication flows, schema definitions, and i18n validation messages.

## Knowledge Docs
- [[auth-schema]]
- [[i18n-guide]]

## Tasks
- [[TASK-040]]
- [[TASK-042]]
- [[TASK-043]]
- [[TASK-044]]`,
  "auth-schema": `# Authentication Schema & Error Codes

Defines canonical error codes returned by the login endpoint:

- \`auth.invalid_credentials\`
- \`auth.email_required\`
- \`auth.password_min_length\`
- \`auth.account_locked\``,
  "i18n-guide": `# i18n JSON Guide

All user-facing validation errors must live under \`locales/<lang>/auth.json\` using dot-separated keys matching [[auth-schema]].`,
  "task-040": `## Objective
Standardize authentication validation error codes in [[auth-schema]] before migrating UI messages.

## Agent Handoff Notes
- [Antigravity]: Schema ကို [[auth-schema]] မှာ အတည်ပြုပြီးပါပြီ။

## Evidence (Auto-filled by Hivemark MCP on completion)
- **Agent:** antigravity (\`google/gemini-2.5-pro\`)
- **Git Commit:** \`a1b2c3d\` — \`feat(auth): define canonical error codes\`
- **Test Output:** \`pnpm test\` → 12 passed (12) (exit 0)`,
  "task-042": `## Objective
Login form validation error message တွေကို hardcoded text ကနေ i18n JSON ဖိုင်ထဲ ပြောင်းထည့်ပေးရန်။

## Agent Handoff Notes
- [Antigravity]: Schema ကို [[auth-schema]] မှာ အတည်ပြုပြီးပါပြီ။`,
  "task-043": `## Objective
Verify login validation messages render accurately across English and Burmese locales after [[TASK-042]] completes.`,
  "task-044": `## Objective
Audit Clerk JWT token verification and WebSocket handshake rejection paths in [[module-auth]].`,
};

export const SAMPLE_LOGS: AgentLogItem[] = [
  {
    id: "log-1",
    taskId: "TASK-044",
    agentId: "claude-code",
    model: "anthropic/claude-opus-4",
    action: "task.claimed",
    payload: { leaseExpiresAt: leaseFuture },
    createdAt: claimedAt,
  },
  {
    id: "log-2",
    taskId: "TASK-040",
    agentId: "antigravity",
    model: "google/gemini-2.5-pro",
    action: "task.completed",
    payload: { commitSha: "a1b2c3d", testSummary: "12 passed (12)" },
    createdAt: new Date(now - 5400_000).toISOString(),
  },
  {
    id: "log-3",
    taskId: "TASK-042",
    agentId: "system",
    model: null,
    action: "task.unlocked",
    payload: { unlockedBy: "TASK-040" },
    createdAt: new Date(now - 5400_000).toISOString(),
  },
];

export const SAMPLE_MODELS: ModelItem[] = [
  {
    modelId: "google/gemini-2.5-flash",
    provider: "google",
    displayName: "Gemini 2.5 Flash",
    inputPricePerM: 0.15,
    outputPricePerM: 0.6,
    tier: "low",
    contextWindow: 1000000,
  },
  {
    modelId: "z-ai/glm-4.5-air",
    provider: "zai",
    displayName: "GLM 4.5 Air",
    inputPricePerM: 0.2,
    outputPricePerM: 0.8,
    tier: "low",
    contextWindow: 128000,
  },
  {
    modelId: "x-ai/grok-3-mini",
    provider: "xai",
    displayName: "Grok 3 Mini",
    inputPricePerM: 0.3,
    outputPricePerM: 0.5,
    tier: "low",
    contextWindow: 131072,
  },
  {
    modelId: "anthropic/claude-3.5-haiku",
    provider: "anthropic",
    displayName: "Claude 3.5 Haiku",
    inputPricePerM: 0.8,
    outputPricePerM: 4.0,
    tier: "low",
    contextWindow: 200000,
  },
  {
    modelId: "google/gemini-2.5-pro",
    provider: "google",
    displayName: "Gemini 2.5 Pro",
    inputPricePerM: 1.25,
    outputPricePerM: 10.0,
    tier: "medium",
    contextWindow: 1000000,
  },
  {
    modelId: "z-ai/glm-4.5",
    provider: "zai",
    displayName: "GLM 4.5",
    inputPricePerM: 1.5,
    outputPricePerM: 6.0,
    tier: "medium",
    contextWindow: 128000,
  },
  {
    modelId: "anthropic/claude-sonnet-4",
    provider: "anthropic",
    displayName: "Claude Sonnet 4",
    inputPricePerM: 3.0,
    outputPricePerM: 15.0,
    tier: "medium",
    contextWindow: 200000,
  },
  {
    modelId: "x-ai/grok-3",
    provider: "xai",
    displayName: "Grok 3",
    inputPricePerM: 3.0,
    outputPricePerM: 15.0,
    tier: "medium",
    contextWindow: 131072,
  },
  {
    modelId: "google/gemini-4-hydrogen",
    provider: "google",
    displayName: "Gemini 4 Hydrogen",
    inputPricePerM: 6.0,
    outputPricePerM: 24.0,
    tier: "high",
    contextWindow: 1000000,
  },
  {
    modelId: "x-ai/grok-4",
    provider: "xai",
    displayName: "Grok 4",
    inputPricePerM: 8.0,
    outputPricePerM: 32.0,
    tier: "high",
    contextWindow: 256000,
  },
  {
    modelId: "anthropic/claude-opus-4",
    provider: "anthropic",
    displayName: "Claude Opus 4",
    inputPricePerM: 15.0,
    outputPricePerM: 75.0,
    tier: "high",
    contextWindow: 200000,
  },
];

export function buildVaultTreeFromNodes(
  nodes: readonly GraphNodeItem[],
  extraFolders: readonly string[] = []
): VaultTreeEntry[] {
  const root: VaultTreeEntry[] = [];

  const ensureFolder = (
    children: VaultTreeEntry[],
    name: string,
    relPath: string
  ): VaultTreeEntry => {
    let existing = children.find(
      (c) => c.kind === "folder" && c.name === name
    );
    if (!existing) {
      existing = { name, relPath, kind: "folder", children: [] };
      children.push(existing);
    }
    return existing;
  };

  for (const folder of extraFolders) {
    const parts = folder.split("/").filter(Boolean);
    let cursor = root;
    let acc = "";
    for (const part of parts) {
      acc = acc ? `${acc}/${part}` : part;
      cursor = ensureFolder(cursor, part, acc).children!;
    }
  }

  for (const node of nodes) {
    if (node.nodeType === "phantom" || node.relPath.startsWith("__phantom__")) {
      continue;
    }
    const parts = node.relPath.split("/").filter(Boolean);
    if (parts.length === 0) continue;

    let cursor = root;
    let acc = "";
    for (let i = 0; i < parts.length - 1; i += 1) {
      const part = parts[i]!;
      acc = acc ? `${acc}/${part}` : part;
      cursor = ensureFolder(cursor, part, acc).children!;
    }

    const fileName = parts[parts.length - 1]!;
    if (!cursor.some((c) => c.relPath === node.relPath)) {
      cursor.push({
        name: fileName,
        relPath: node.relPath,
        kind: "file",
        nodeType: node.nodeType,
      });
    }
  }

  const sortTree = (entries: VaultTreeEntry[]): VaultTreeEntry[] => {
    entries.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === "folder" ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const entry of entries) {
      if (entry.children) sortTree(entry.children);
    }
    return entries;
  };

  return sortTree(root);
}
