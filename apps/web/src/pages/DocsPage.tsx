import {
  ArrowRight,
  ArrowUpCircle,
  BookOpen,
  Check,
  Copy,
  Database,
  KeyRound,
  Network,
  PlugZap,
  Rocket,
  Search,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AgentLogoSvg } from "@/components/ui/agent-logos";
import { Badge } from "@/components/ui/badge";
import { BrandMark } from "@/components/ui/brand-mark";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ThemeToggle } from "@/components/ui/theme-toggle";

export interface DocsPageProps {
  onOpenDashboard: () => void;
  onNavigateLanding: () => void;
  onOpenLegal?: (page: "privacy" | "terms" | "security") => void;
  onOpenChangelog?: () => void;
}

type DocSectionId =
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

const DOC_SECTIONS: DocSectionMeta[] = [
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
    subtitle: "Detect & register all 7 supported coding agents",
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

function CodeSnippet({
  label,
  code,
  copiedKey,
  onCopy,
}: {
  label: string;
  code: string;
  copiedKey: string | null;
  onCopy: (key: string, text: string) => void;
}) {
  const isCopied = copiedKey === label;
  return (
    <div className="overflow-hidden rounded-[8px] border border-hm-border bg-hm-canvas">
      <div className="flex items-center justify-between border-b border-hm-border bg-hm-subtle/70 px-3 py-1.5">
        <span className="font-mono text-[11px] font-medium text-hm-ink-muted">
          {label}
        </span>
        <button
          type="button"
          onClick={() => onCopy(label, code)}
          className="inline-flex items-center gap-1 rounded-[6px] px-2 py-0.5 text-[11px] font-medium text-hm-ink-muted hover:bg-hm-surface hover:text-hm-ink cursor-pointer"
        >
          {isCopied ? (
            <Check className="h-3 w-3 text-hm-accent" />
          ) : (
            <Copy className="h-3 w-3" />
          )}
          {isCopied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="p-3.5 font-mono text-[12px] leading-relaxed text-hm-ink whitespace-pre-wrap break-all">
        {code}
      </pre>
    </div>
  );
}

function SectionCard({
  id,
  title,
  badge,
  children,
}: {
  id: string;
  title: string;
  badge?: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      className="scroll-mt-6 rounded-[12px] border border-hm-border bg-hm-surface p-6 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hm-border pb-3">
        <h2 className="text-[18px] font-medium text-hm-ink">
          {title}
        </h2>
        {badge && (
          <span className="font-mono text-[12px] text-hm-ink-muted">{badge}</span>
        )}
      </div>
      <div className="space-y-4 text-[14px] leading-relaxed text-hm-ink-muted">
        {children}
      </div>
    </section>
  );
}

export function DocsPage({
  onOpenDashboard,
  onNavigateLanding,
  onOpenLegal,
  onOpenChangelog,
}: DocsPageProps) {
  const [activeId, setActiveId] = useState<DocSectionId>("quickstart");
  const [filter, setFilter] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const contentWrapperRef = useRef<HTMLDivElement>(null);
  const programmaticScrollUntilRef = useRef(0);

  useEffect(() => {
    const wrapper = contentWrapperRef.current;
    if (!wrapper) return;
    const viewport = wrapper.querySelector(
      "[data-radix-scroll-area-viewport]"
    ) as HTMLElement | null;
    if (!viewport) return;

    const handleScroll = () => {
      if (Date.now() < programmaticScrollUntilRef.current) return;
      const vpTop = viewport.getBoundingClientRect().top;
      let currentId: DocSectionId = DOC_SECTIONS[0]!.id;
      for (const sec of DOC_SECTIONS) {
        const el = document.getElementById(sec.id);
        if (!el) continue;
        const offset = el.getBoundingClientRect().top - vpTop;
        if (offset <= 120) {
          currentId = sec.id;
        }
      }
      setActiveId(currentId);
    };

    viewport.addEventListener("scroll", handleScroll, { passive: true });
    return () => viewport.removeEventListener("scroll", handleScroll);
  }, []);

  const filteredSections = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return DOC_SECTIONS;
    return DOC_SECTIONS.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.subtitle.toLowerCase().includes(q) ||
        s.keywords.includes(q)
    );
  }, [filter]);

  const handleCopy = (key: string, text: string) => {
    void navigator.clipboard?.writeText(text).catch(() => undefined);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1800);
  };

  const jumpTo = (id: DocSectionId) => {
    setActiveId(id);
    programmaticScrollUntilRef.current = Date.now() + 600;
    const el = document.getElementById(id);
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="flex h-dvh w-screen flex-col overflow-hidden bg-hm-canvas text-hm-ink">
      {/* Top Navbar */}
      <header className="flex h-16 shrink-0 items-center justify-between border-b border-hm-border bg-hm-surface px-6">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onNavigateLanding}
            className="flex items-center gap-2.5 text-[15px] font-medium text-hm-ink cursor-pointer"
          >
            <BrandMark className="h-6 w-6" />
            <span>HiveMD</span>
          </button>
          <Badge tone="neutral" className="font-mono text-[11px]">
            Docs
          </Badge>
        </div>

        <div className="flex items-center gap-2.5">
          <ThemeToggle />
          <Button variant="ghost" size="sm" onClick={onNavigateLanding}>
            Overview
          </Button>
          {onOpenChangelog && (
            <Button variant="ghost" size="sm" onClick={onOpenChangelog}>
              Changelog
            </Button>
          )}
          <Button variant="primary" size="sm" onClick={onOpenDashboard}>
            Open Dashboard
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </header>

      {/* Main Split Layout */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left TOC Sidebar */}
        <aside className="hidden w-[280px] shrink-0 flex-col border-r border-hm-border bg-hm-subtle md:flex">
          <div className="shrink-0 border-b border-hm-border p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-hm-ink-muted" />
              <input
                type="text"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Search docs..."
                className="h-8 w-full rounded-[6px] border border-hm-border bg-hm-surface pl-8 pr-3 text-[13px] text-hm-ink placeholder:text-hm-ink-muted focus:border-hm-accent focus:outline-none"
              />
            </div>
          </div>

          <ScrollArea className="flex-1 min-h-0" viewportClassName="p-3">
            <nav className="space-y-1" aria-label="Documentation chapters">
              {filteredSections.map((sec) => {
                const Icon = sec.icon;
                const active = activeId === sec.id;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => jumpTo(sec.id)}
                    className={`flex w-full items-start gap-2.5 rounded-[8px] px-3 py-2 text-left transition-colors cursor-pointer ${
                      active
                        ? "border border-hm-border bg-hm-surface text-hm-ink"
                        : "border border-transparent text-hm-ink-muted hover:bg-hm-surface/60 hover:text-hm-ink"
                    }`}
                  >
                    <Icon
                      className={`mt-0.5 h-4 w-4 shrink-0 ${
                        active ? "text-hm-accent" : "text-hm-ink-muted"
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-medium">
                        {sec.title}
                      </div>
                      <div className="truncate text-[11px] text-hm-ink-muted">
                        {sec.subtitle}
                      </div>
                    </div>
                  </button>
                );
              })}
            </nav>
          </ScrollArea>
        </aside>

        {/* Right Documentation Content */}
        <div ref={contentWrapperRef} className="flex min-w-0 flex-1 overflow-hidden">
        <ScrollArea className="flex-1 min-h-0" viewportClassName="p-6 lg:p-10">
          <div className="mx-auto max-w-[820px] space-y-6 pb-12">
            {/* Mobile Section Pills */}
            <div className="flex flex-wrap gap-1.5 md:hidden">
              {DOC_SECTIONS.map((sec) => (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => jumpTo(sec.id)}
                  className={`rounded-[6px] border px-2.5 py-1 text-[12px] font-medium cursor-pointer ${
                    activeId === sec.id
                      ? "border-hm-accent bg-hm-accent/10 text-hm-ink"
                      : "border-hm-border bg-hm-surface text-hm-ink-muted"
                  }`}
                >
                  {sec.title}
                </button>
              ))}
            </div>

            <SectionCard
              id="quickstart"
              title="1. Personal Quickstart (Zero Config)"
              badge="Default · Offline SQLite WAL"
            >
              <p>
                Personal Mode requires <strong className="text-hm-ink">zero cloud accounts</strong>,{" "}
                <strong className="text-hm-ink">zero Postgres</strong>,{" "}
                <strong className="text-hm-ink">zero `.env`</strong>, and{" "}
                <strong className="text-hm-ink">zero sign-in</strong>. Fresh setups start clean
                with <strong className="text-hm-ink">0 default tasks</strong> inside{" "}
                <code className="font-mono text-hm-ink">./.hivemd/vault</code> (with an
                auto-generated <code className="font-mono text-hm-ink">.hivemark/.gitignore</code>
                ), storing locks and your <code className="font-mono text-hm-ink">[[wikilink]]</code>{" "}
                graph in <code className="font-mono text-hm-ink">.hivemark/hivemark.db</code>{" "}
                using Node.js built-in <code className="font-mono text-hm-ink">node:sqlite</code>{" "}
                in WAL mode.
              </p>
              <CodeSnippet
                label="Zero-Clone npm Quickstart — Install, Update & Local Web"
                copiedKey={copiedKey}
                onCopy={handleCopy}
                code={`# 1. Install or update HiveMD (interactive wizard + clean ./.hivemd/vault + IDE MCP + /next-hivemd workflow)
npx -y hivemd@latest init

# 2. Launch the built-in Local Web Dashboard (Vault · Kanban · Graph) at http://localhost:4310/app
npx -y hivemd@latest web`}
              />
              <CodeSnippet
                label="Full Local Web Dashboard + API (From Source)"
                copiedKey={copiedKey}
                onCopy={handleCopy}
                code={`git clone https://github.com/pyaephyomaungdev/HiveMD.git
cd HiveMD
pnpm install && pnpm build
pnpm run setup   # interactive wizard + links hivemd CLI
pnpm run dev     # open http://hivemd.localhost:4310 (or hivemd open)`}
              />
            </SectionCard>

            <SectionCard
              id="auto-connect"
              title="2. Auto-Detect & Connect IDEs"
              badge="One-Command Registration"
            >
              <p>
                AI coding agents (Antigravity, Claude Code, Codex, Cursor, Gemini
                CLI, OpenCode, ZCode) do not scan arbitrary running ports for
                security reasons — they only load MCP servers listed in their
                config files. HiveMD includes{" "}
                <code className="font-mono text-hm-ink">hivemd connect</code> (plus
                a 1-click button inside <strong className="text-hm-ink">Dashboard → MCP &amp; Keys</strong>)
                to detect installed IDEs on your machine, back up existing configs (
                <code className="font-mono text-hm-ink">.bak</code>), and safely merge{" "}
                <code className="font-mono text-hm-ink">mcpServers.hivemd</code> without
                touching your other MCP servers.
              </p>

              <div className="grid gap-2.5 sm:grid-cols-2">
                {[
                  {
                    id: "antigravity" as const,
                    name: "Antigravity",
                    path: "~/.gemini/antigravity/mcp_config.json",
                  },
                  {
                    id: "claude-code" as const,
                    name: "Claude Code",
                    path: "~/.claude.json · .mcp.json",
                  },
                  {
                    id: "codex" as const,
                    name: "Codex",
                    path: "~/.codex/config.toml · .codex/config.toml",
                  },
                  {
                    id: "cursor" as const,
                    name: "Cursor",
                    path: "~/.cursor/mcp.json · .cursor/mcp.json",
                  },
                  {
                    id: "gemini-cli" as const,
                    name: "Gemini CLI",
                    path: "~/.gemini/settings.json · .gemini/settings.json",
                  },
                  {
                    id: "opencode" as const,
                    name: "OpenCode",
                    path: "~/.config/opencode/opencode.json · opencode.json",
                  },
                  {
                    id: "zcode" as const,
                    name: "ZCode",
                    path: "~/.zcode/mcp.json · .zcode/mcp.json",
                  },
                ].map((ide) => (
                  <div
                    key={ide.id}
                    className="flex items-center gap-3 rounded-[8px] border border-hm-border bg-hm-canvas p-3"
                  >
                    <AgentLogoSvg brand={ide.id} className="h-5 w-5 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold text-hm-ink">
                        {ide.name}
                      </div>
                      <div className="truncate font-mono text-[11px] text-hm-ink-muted">
                        {ide.path}
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <CodeSnippet
                label="Preview & auto-connect all detected IDEs"
                copiedKey={copiedKey}
                onCopy={handleCopy}
                code={`# 1. Preview what IDEs are detected (no files modified)
pnpm run connect -- --dry-run

# 2. Auto-connect detected IDEs to your vault (creates .bak backup first)
pnpm run connect -- --vault ./templates/sample-vault

# 3. Connect to a Remote Team Cloudflare Worker URL instead
pnpm run connect -- --url https://your-hivemd.workers.dev/api/mcp --token hmd_agent_...

# 4. Cleanly remove HiveMD from IDE configs
pnpm run disconnect`}
              />
            </SectionCard>

            <SectionCard
              id="vault-graph"
              title="3. Built-in Markdown Vault & Wikilink Graph"
              badge="Plain .md on disk"
            >
              <p>
                Every note, cluster hub, task card, and agent log is a plain{" "}
                <code className="font-mono text-hm-ink">.md</code> file on disk (or in
                Cloudflare D1 in Team Cloud mode). Edit in Split Mode with live{" "}
                <code className="font-mono text-hm-ink">[[wikilink]]</code> autocomplete,
                YAML frontmatter properties, interactive{" "}
                <code className="font-mono text-hm-ink">- [ ]</code> checkboxes, Obsidian
                callouts (<code className="font-mono text-hm-ink">&gt; [!NOTE]</code>),
                and screenshot paste/upload.
              </p>
              <div className="grid gap-2 text-[13px] sm:grid-cols-2">
                <div className="rounded-[8px] border border-hm-border bg-hm-canvas p-3">
                  <div className="font-semibold text-hm-ink">Keyboard Shortcuts</div>
                  <ul className="mt-1.5 space-y-1 font-mono text-[12px]">
                    <li>⌘K — Quick Switcher</li>
                    <li>⌘\ — Collapse / Expand Sidebar</li>
                    <li>⌘S — Save Note Now</li>
                    <li>⌘B / ⌘I — Bold / Italic</li>
                  </ul>
                </div>
                <div className="rounded-[8px] border border-hm-border bg-hm-canvas p-3">
                  <div className="font-semibold text-hm-ink">Graph Subgraph Context</div>
                  <p className="mt-1.5 text-[12px]">
                    <code className="font-mono text-hm-ink">get_graph_context</code>{" "}
                    returns only 1-hop or 2-hop linked docs around a task, cutting
                    agent prompt tokens by up to 94%.
                  </p>
                </div>
              </div>
            </SectionCard>

            <SectionCard
              id="mcp-reference"
              title="4. MCP Server Reference (14 Tools + /next-hivemd)"
              badge="Stdio & Streamable HTTP"
            >
              <p>
                HiveMD exposes 14 tools over both local{" "}
                <code className="font-mono text-hm-ink">stdio</code> and Streamable HTTP (
                <code className="font-mono text-hm-ink">/api/mcp</code>):
              </p>
              <div className="overflow-hidden rounded-[8px] border border-hm-border">
                <table className="w-full text-left text-[12px]">
                  <thead className="border-b border-hm-border bg-hm-subtle/80 text-hm-ink">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Tool</th>
                      <th className="px-3 py-2 font-semibold">Purpose</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hm-border bg-hm-canvas">
                    {[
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
                    ].map(([tool, desc]) => (
                      <tr key={tool}>
                        <td className="px-3 py-2 font-mono text-hm-ink">{tool}</td>
                        <td className="px-3 py-2">{desc}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SectionCard>

            <SectionCard
              id="sync-architecture"
              title="5. How SQLite WAL, Cloudflare D1 & PostgreSQL Sync Work"
              badge="Hybrid Storage"
            >
              <p>
                HiveMD separates <strong className="text-hm-ink">coordination state</strong>{" "}
                (tasks, atomic locks, graph nodes/edges, audit logs, tokens) from{" "}
                <strong className="text-hm-ink">Markdown files</strong>:
              </p>
              <ul className="list-disc space-y-1.5 pl-5">
                <li>
                  <strong className="text-hm-ink">Personal Local (SQLite WAL):</strong>{" "}
                  Zero config. Multiple local agents share{" "}
                  <code className="font-mono text-hm-ink">.hivemark/hivemark.db</code>{" "}
                  with <code className="font-mono text-hm-ink">BEGIN IMMEDIATE</code>{" "}
                  locking on the same machine.
                </li>
                <li>
                  <strong className="text-hm-ink">Cloudflare Free Cloud (Workers + D1 + R2):</strong>{" "}
                  Both coordination state and <code className="font-mono text-hm-ink">vault_files</code>{" "}
                  live in Cloudflare D1, using single-statement atomic{" "}
                  <code className="font-mono text-hm-ink">UPDATE ... RETURNING *</code>{" "}
                  for race-free team claims.
                </li>
                <li>
                  <strong className="text-hm-ink">Git + D1 or Docker + Postgres:</strong>{" "}
                  Keep <code className="font-mono text-hm-ink">.md</code> files in Git
                  (or Docker volume) while sharing atomic task locks across remote machines.
                </li>
              </ul>
            </SectionCard>

            <SectionCard
              id="team-setup"
              title="6. Opt-In Team Setup (Free Cloudflare D1 & Docker)"
              badge="$0/mo Free Tier"
            >
              <p>
                Use the interactive wizard (<code className="font-mono text-hm-ink">pnpm run setup</code>)
                or deploy directly to Cloudflare Workers + D1:
              </p>
              <CodeSnippet
                label="Free Cloudflare Workers + D1 Team Deployment"
                copiedKey={copiedKey}
                onCopy={handleCopy}
                code={`pnpm run setup:cloudflare
# Follows:
# 1. npx wrangler login
# 2. npx wrangler d1 create hivemd-db   (set database_id in wrangler.jsonc)
# 3. npx wrangler d1 migrations apply hivemd-db --remote
# 4. pnpm --filter @hivemark/web build
# 5. printf '%s' '<YOUR_32_CHAR_ADMIN_TOKEN>' | npx wrangler secret put HIVEMARK_ADMIN_TOKEN
# 6. npx wrangler deploy`}
              />
              <CodeSnippet
                label="Self-Hosted Docker + PostgreSQL 16"
                copiedKey={copiedKey}
                onCopy={handleCopy}
                code={`pnpm run setup -- --mode=postgres
docker compose up -d`}
              />
            </SectionCard>

            <SectionCard
              id="security-rbac"
              title="7. Security Hardening & Scoped RBAC"
              badge="RBAC · CSRF · rate limits"
            >
              <p>
                Team deployments fail closed if{" "}
                <code className="font-mono text-hm-ink">AUTH_MODE=local</code> is used
                on non-loopback hosts (<code className="font-mono text-hm-ink">0.0.0.0</code>)
                or remote databases (<code className="font-mono text-hm-ink">d1://</code>,{" "}
                <code className="font-mono text-hm-ink">postgres://</code>).
              </p>
              <div className="grid gap-2.5 sm:grid-cols-3">
                {[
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
                ].map((item) => (
                  <div
                    key={item.role}
                    className="rounded-[8px] border border-hm-border bg-hm-canvas p-3"
                  >
                    <div className="flex items-center gap-1.5 font-mono text-[12px] font-semibold text-hm-ink">
                      <KeyRound className="h-3.5 w-3.5 text-hm-accent" />
                      {item.role}
                    </div>
                    <p className="mt-1 text-[12px]">{item.desc}</p>
                  </div>
                ))}
              </div>
              <p className="text-[13px]">
                Additional protections include SHA-256 hashed tokens,{" "}
                <code className="font-mono text-hm-ink">HttpOnly; SameSite=Strict</code>{" "}
                session cookies with CSRF origin checks, MCP HTTP DNS-rebinding{" "}
                <code className="font-mono text-hm-ink">Host</code> allowlists, PNG/JPEG/WebP/GIF
                binary magic-byte verification, <code className="font-mono text-hm-ink">429</code>{" "}
                auth rate limiting, and secret scrubbing in audit logs. Built-in trust
                pages are available at{" "}
                <code className="font-mono text-hm-ink">/security</code>,{" "}
                <code className="font-mono text-hm-ink">/privacy</code>, and{" "}
                <code className="font-mono text-hm-ink">/terms</code>. Deleting tasks from the
                Dashboard Inspector moves their Markdown source safely into{" "}
                <code className="font-mono text-hm-ink">.hivemark/trash/</code> rather than
                permanently erasing it.
              </p>
            </SectionCard>

            <SectionCard
              id="updates"
              title="8. Updating HiveMD (OTA & Self-Update)"
              badge="Zero Re-Clone"
            >
              <p>
                You <strong className="text-hm-ink">never need to re-clone</strong> HiveMD to
                update, and your <code className="font-mono text-hm-ink">.hivemd/vault/</code>{" "}
                notes and database are always preserved. The Dashboard checks{" "}
                <code className="font-mono text-hm-ink">GET /api/system/version</code> (24h
                cache, offline-safe) and displays an <strong className="text-hm-ink">Update</strong>{" "}
                pill in the sidebar footer whenever a newer release is published.
              </p>
              <CodeSnippet
                label="Update commands by install mode"
                copiedKey={copiedKey}
                onCopy={handleCopy}
                code={`# Global npm CLI (or check installed version)
npm install -g hivemd@latest
hivemd --version

# Or self-update / dry-run check
hivemd update
hivemd update --dry-run

# Local Git Clone — sync local changes to your global hivemd binary
pnpm install:global

# Self-Hosted Docker Team Mode
docker compose pull && docker compose up -d

# Cloudflare Worker Team Mode
# Automatic OTA on v*.*.* Git tag via .github/workflows/release.yml — just refresh!`}
              />
            </SectionCard>

            {onOpenLegal && (
              <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-hm-border pt-6 text-[13px] text-hm-ink-muted">
                <span>HiveMD Documentation · Open Source (MIT)</span>
                <div className="flex items-center gap-4">
                  <button
                    type="button"
                    onClick={() => onOpenLegal("security")}
                    className="hover:text-hm-ink cursor-pointer"
                  >
                    Security
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenLegal("privacy")}
                    className="hover:text-hm-ink cursor-pointer"
                  >
                    Privacy Policy
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenLegal("terms")}
                    className="hover:text-hm-ink cursor-pointer"
                  >
                    Terms &amp; Conditions
                  </button>
                </div>
              </footer>
            )}
          </div>
        </ScrollArea>
        </div>
      </div>
    </div>
  );
}
