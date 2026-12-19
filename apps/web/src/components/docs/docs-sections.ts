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

export type DocSectionId =
  | "quickstart"
  | "auto-connect"
  | "vault-graph"
  | "mcp-reference"
  | "sync-architecture"
  | "team-setup"
  | "security-rbac"
  | "updates";

interface DocSectionMeta {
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
    subtitle: "Notes, [[wikilinks]], properties & assets",
    icon: BookOpen,
    keywords: "vault markdown obsidian wikilink graph properties shortcuts",
  },
  {
    id: "mcp-reference",
    title: "MCP Server Reference",
    subtitle: "18 tools, resources, prompt & /next-hivemd execution loop",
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
