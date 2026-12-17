import {
  ArrowUpCircle,
  BookOpen,
  Database,
  Network,
  PlugZap,
  Rocket,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import type { AgentBrandId } from "@/components/ui/agent-logos";

export type DocSectionId =
  | "quickstart"
  | "auto-connect"
  | "vault-graph"
  | "mcp-reference"
  | "sync-architecture"
  | "team-setup"
  | "security-rbac"
  | "updates";

export interface DocSectionMeta {
  id: DocSectionId;
  title: string;
  subtitle: string;
  icon: typeof Rocket;
  keywords: string;
}

export const DOC_SECTIONS: DocSectionMeta[] = [
  {
    id: "quickstart",
    title: "Personal Quickstart",
    subtitle: "30-second zero-config offline SQLite WAL setup",
    icon: Rocket,
    keywords: "personal local sqlite wal install quickstart zero config",
  },
  {
    id: "auto-connect",
    title: "Auto-Connect IDEs",
    subtitle: "Detect & register Antigravity, Claude Code, Cursor, ZCode",
    icon: PlugZap,
    keywords:
      "auto detect connect hivemd mcp_config.json claude.json cursor zcode antigravity codex gemini-cli opencode config.toml settings.json opencode.json",
  },
  {
    id: "vault-graph",
    title: "Markdown Vault & Graph",
    subtitle: "Obsidian-grade notes, [[wikilinks]], properties & assets",
    icon: BookOpen,
    keywords: "vault markdown obsidian wikilink graph properties shortcuts",
  },
  {
    id: "mcp-reference",
    title: "MCP Server Reference",
    subtitle: "14 tools, resources, prompt & /next-hivemd execution loop",
    icon: Terminal,
    keywords: "mcp tools claim_next_task complete_task evidence gate next",
  },
  {
    id: "sync-architecture",
    title: "Sync Architecture",
    subtitle: "How SQLite WAL, Cloudflare D1 & PostgreSQL sync work",
    icon: Database,
    keywords: "sqlite wal postgres d1 sync locks database files git",
  },
  {
    id: "team-setup",
    title: "Team Setup (Opt-In)",
    subtitle: "Cloudflare Free Tier ($0), Git + D1 Hybrid & Docker",
    icon: Network,
    keywords: "team cloudflare worker d1 r2 wrangler docker postgres setup",
  },
  {
    id: "security-rbac",
    title: "Security & RBAC",
    subtitle: "Scoped tokens, HttpOnly cookies, CSRF & audit defenses",
    icon: ShieldCheck,
    keywords: "security audit rbac admin agent viewer token csrf xss path",
  },
  {
    id: "updates",
    title: "Updates & OTA",
    subtitle: "Zero re-clone self-updates via hivemd update & CI/CD",
    icon: ArrowUpCircle,
    keywords: "update ota upgrade version hivemd update docker cloudflare npm trash delete",
  },
];

/** IDE config locations shown in the Auto-Connect section. */
export const DOCS_IDE_CONFIGS: Array<{
  id: AgentBrandId;
  name: string;
  path: string;
}> = [
  {
    id: "antigravity",
    name: "Antigravity",
    path: "~/.gemini/antigravity/mcp_config.json",
  },
  {
    id: "claude-code",
    name: "Claude Code",
    path: "~/.claude.json · .mcp.json",
  },
  {
    id: "cursor",
    name: "Cursor",
    path: "~/.cursor/mcp.json · .cursor/mcp.json",
  },
  {
    id: "zcode",
    name: "ZCode",
    path: "~/.zcode/mcp.json · .zcode/mcp.json",
  },
  {
    id: "codex",
    name: "Codex",
    path: "~/.codex/config.toml · .codex/config.toml",
  },
  {
    id: "gemini-cli",
    name: "Gemini CLI",
    path: "~/.gemini/settings.json · .gemini/settings.json",
  },
  {
    id: "opencode",
    name: "OpenCode",
    path: "~/.config/opencode/opencode.json · opencode.json",
  },
];

/** MCP tools and what each does, for the MCP Server Reference table. */
export const DOCS_MCP_TOOLS: Array<[tool: string, purpose: string]> = [
  ["claim_next_task", "Atomically lock next ready task matching model tier"],
  ["get_graph_context", "Fetch 1-hop or 2-hop [[wikilink]] cluster & docs"],
  ["create_task", "Create TASK-NNN.md + sync dependencies"],
  ["handoff_task", "Release lock & append ## Agent Handoff Notes"],
  ["complete_task", "Verify git SHA + passing tests, unlock backlog tasks"],
  ["list_tasks", "List tasks after reaping expired leases"],
  ["get_task", "Read one task: fields, lease & Markdown source"],
  ["renew_lease", "Heartbeat: extend your task lease before it expires"],
  ["recommend_model", "Suggest model for a task or complexity (read-only)"],
  ["release_task_lock", "Manually unlock a claimed task"],
  ["list_vault_tree", "Browse folders & Markdown files"],
  ["search_vault_notes", "Full-text search across notes"],
  ["read_vault_note", "Read note by relPath or slug"],
  ["write_vault_note", "Write knowledge/ or clusters/ notes (tasks/ blocked)"],
];

/** Token roles described in the Security & RBAC section. */
export const DOCS_RBAC_ROLES: Array<{ role: string; desc: string }> = [
  {
    role: "admin",
    desc: "Full Vault CRUD, task lifecycle, mint & revoke tokens.",
  },
  {
    role: "agent",
    desc: "MCP tools, task claim/complete, knowledge/ writes. Blocked from tasks/*.md overwrite & DELETE.",
  },
  {
    role: "viewer",
    desc: "Strictly read-only across REST and /api/mcp.",
  },
];
