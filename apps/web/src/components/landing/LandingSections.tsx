import {
  ArrowRight,
  Check,
  ChevronDown,
  Coffee,
  Copy,
  HardDrive,
  Heart,
  ShieldCheck,
  Terminal,
  Users,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { AgentLogoSvg, type AgentBrandId } from "@/components/ui/agent-logos";
import { Badge } from "@/components/ui/badge";
import { BrandMark } from "@/components/ui/brand-mark";
import { Button } from "@/components/ui/button";

export type LegalKind = "privacy" | "terms" | "security";

const AGENTS: Array<{ id: AgentBrandId; label: string }> = [
  { id: "antigravity", label: "Antigravity" },
  { id: "claude-code", label: "Claude Code" },
  { id: "codex", label: "Codex" },
  { id: "cursor", label: "Cursor" },
  { id: "gemini-cli", label: "Gemini CLI" },
  { id: "opencode", label: "OpenCode" },
  { id: "zcode", label: "ZCode" },
];

function SectionHeading({
  title,
  subtitle,
}: {
  title: string;
  subtitle?: string;
}) {
  return (
    <div className="max-w-[58ch]">
      <h2 className="text-balance text-[28px] font-medium leading-[1.2] tracking-[-0.01em] text-hm-ink">
        {title}
      </h2>
      {subtitle && (
        <p className="mt-3 text-[15px] leading-[1.6] text-hm-ink-muted">
          {subtitle}
        </p>
      )}
    </div>
  );
}

/** Copyable install command, the hero's secondary action. */
export function InstallCommand() {
  const [copied, setCopied] = useState(false);
  const command = "npx -y hivemd@latest init";

  const handleCopy = () => {
    void navigator.clipboard?.writeText(command).catch(() => undefined);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="inline-flex h-11 max-w-full items-center gap-3 rounded-[8px] border border-hm-border bg-hm-surface pl-4 pr-1.5 transition-colors hover:border-hm-border-strong">
      <span aria-hidden="true" className="font-mono text-[13px] text-hm-ink-muted">
        $
      </span>
      <code className="truncate font-mono text-[13px] text-hm-ink">{command}</code>
      <button
        type="button"
        onClick={handleCopy}
        aria-label="Copy setup command"
        className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[6px] px-2.5 text-[12px] font-medium text-hm-ink-muted transition-colors hover:bg-hm-subtle hover:text-hm-ink active:translate-y-px"
      >
        {copied ? (
          <Check className="h-3.5 w-3.5 text-hm-accent" />
        ) : (
          <Copy className="h-3.5 w-3.5" />
        )}
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

/** "Works with" logo row, the band at the foot of the hero. */
export function WorksWithRow() {
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-3">
      <span className="text-[12px] text-hm-ink-muted">Works with</span>
      {AGENTS.map((agent) => (
        <span
          key={agent.id}
          className="inline-flex items-center gap-2 text-[13px] font-medium text-hm-ink"
        >
          <AgentLogoSvg brand={agent.id} className="h-4 w-4 shrink-0" />
          {agent.label}
        </span>
      ))}
    </div>
  );
}

type PreviewTask = {
  id: string;
  title: string;
  meta: ReactNode;
  tone?: "done";
};

const PREVIEW_COLUMNS: Array<{ name: string; count: number; tasks: PreviewTask[]; hideOnMobile?: boolean }> = [
  {
    name: "Ready",
    count: 1,
    hideOnMobile: true,
    tasks: [
      {
        id: "TASK-043",
        title: "Add E2E locale switch test for login validation",
        meta: <span>Unlocked by TASK-042</span>,
      },
    ],
  },
  {
    name: "Claimed",
    count: 1,
    hideOnMobile: true,
    tasks: [
      {
        id: "TASK-044",
        title: "Harden Clerk JWT session refresh edge cases",
        meta: (
          <span className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-hm-amber" aria-hidden="true" />
              claude-code
            </span>
            <span className="tabular-nums">24:13</span>
          </span>
        ),
      },
    ],
  },
  {
    name: "Done",
    count: 2,
    tasks: [
      {
        id: "TASK-042",
        title: "Move login validation messages to i18n JSON",
        meta: (
          <span className="flex items-center gap-1.5 text-hm-accent">
            <ShieldCheck className="h-3.5 w-3.5" />
            Evidence verified
          </span>
        ),
        tone: "done",
      },
    ],
  },
];

const EVIDENCE_ROWS: Array<{ check: string; value: string; note: string }> = [
  { check: "git commit", value: "a1b2c3d", note: "3 files, all inside scope" },
  { check: "pnpm test", value: "16 passed (16)", note: "exit 0" },
];

/**
 * Hero product view: the board with one task's verified evidence. Built in
 * code from the same sample tasks the dashboard demo uses.
 */
export function HeroBoardPreview() {
  return (
    <figure
      aria-label="HiveMD task board with verified evidence for TASK-042"
      className="overflow-hidden rounded-[14px] border border-hm-border bg-hm-surface shadow-[0_8px_24px_rgba(23,22,20,0.06)]"
    >
      <div className="flex h-11 items-center justify-between border-b border-hm-border px-4">
        <span className="text-[13px] font-medium text-hm-ink">Task Board</span>
        <span className="font-mono text-[12px] text-hm-ink-muted">vault/tasks</span>
      </div>

      <div className="grid gap-3 bg-hm-canvas p-3 sm:grid-cols-3">
        {PREVIEW_COLUMNS.map((column) => (
          <div
            key={column.name}
            className={`min-w-0 space-y-2 ${column.hideOnMobile ? "hidden sm:block" : ""}`}
          >
            <div className="flex items-center justify-between px-1 text-[12px] text-hm-ink-muted">
              <span className="font-medium">{column.name}</span>
              <span className="font-mono tabular-nums">{column.count}</span>
            </div>
            {column.tasks.map((task) => (
              <div
                key={task.id}
                className={`rounded-[8px] border bg-hm-surface p-3 ${
                  task.tone === "done" ? "border-hm-accent-border" : "border-hm-border"
                }`}
              >
                <div className="font-mono text-[11px] text-hm-ink-muted">{task.id}</div>
                <p className="mt-1 text-[13px] leading-[1.4] text-hm-ink">{task.title}</p>
                <div className="mt-3 text-[11px] text-hm-ink-muted font-mono">{task.meta}</div>
              </div>
            ))}
          </div>
        ))}
      </div>

      <div className="border-t border-hm-border px-4 py-4">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-[13px] font-medium text-hm-ink">Evidence</span>
          <span className="font-mono text-[12px] text-hm-ink-muted">complete_task · TASK-042</span>
        </div>
        <dl className="mt-3 divide-y divide-hm-border rounded-[8px] border border-hm-border">
          {EVIDENCE_ROWS.map((row) => (
            <div
              key={row.check}
              className="grid grid-cols-[16px_96px_1fr] items-center gap-3 px-3 py-2.5 font-mono text-[12px] sm:grid-cols-[16px_104px_1fr_auto]"
            >
              <Check className="h-4 w-4 text-hm-accent" aria-hidden="true" />
              <dt className="text-hm-ink-muted">{row.check}</dt>
              <dd className="truncate text-hm-ink tabular-nums">{row.value}</dd>
              <dd className="hidden text-hm-ink-muted sm:block">{row.note}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 flex items-center gap-2 font-mono text-[12px] text-hm-ink-muted">
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          status done, TASK-043 moved to Ready
        </p>
      </div>
    </figure>
  );
}

/** Asymmetric 2-column hairline specification ledger (replaces 3-col card grid). */
export function FeaturesSection() {
  const [activeLink, setActiveLink] = useState<"cluster" | "depends" | "evidence">(
    "cluster"
  );

  const specs = [
    {
      name: "Markdown vault",
      mechanism: "Multi-tab editor · split preview · ⌘K",
      detail:
        "YAML properties, callouts, interactive checklists, image paste, and rename-with-wikilink refactoring built directly into the workspace.",
    },
    {
      name: "Graph-scoped context",
      mechanism: "get_graph_context(depth=1|2)",
      detail:
        "[[Links]] and frontmatter edges form a local graph so agents pull only the cluster around a task instead of scanning the full repo.",
    },
    {
      name: "Atomic task locking",
      mechanism: "SQLite WAL · Cloudflare D1 · Postgres",
      detail:
        "Concurrent claims serialize in the database so two agents never take the same task. Crashed 30-minute leases reap automatically.",
    },
    {
      name: "Model auto-tiering",
      mechanism: "24h catalog sync + offline fallback",
      detail:
        "Routes Low (<$1/1M), Medium ($1–$5/1M), and High (>$5/1M) tasks across Google, Anthropic, xAI, and Z.AI.",
    },
    {
      name: "Evidence gate",
      mechanism: "complete_task -> git + test_output",
      detail:
        "Verifies the commit SHA via git and rejects placeholder test output before writing ## Evidence and promoting dependent backlog tasks.",
    },
    {
      name: "One-step IDE connect",
      mechanism: "hivemd connect (.bak backup)",
      detail:
        "Detects Antigravity, Claude Code, Codex, Cursor, Gemini CLI, OpenCode, and ZCode on your machine and registers HiveMD without touching your other MCP servers.",
    },
  ];

  const threadExamples = {
    cluster: {
      label: "[[module-auth]]",
      summary: "Links TASK-042 to auth-schema.md and i18n-guide.md in 1 hop.",
    },
    depends: {
      label: "depends_on: [[TASK-042]]",
      summary: "Keeps TASK-043 locked in backlog until TASK-042 passes Evidence Gate.",
    },
    evidence: {
      label: "git_commit + test_output",
      summary: "Verified commit a1b2c3d and exitCode 0 test transcript before done.",
    },
  };

  return (
    <section
      id="features"
      className="scroll-mt-16 border-t border-hm-border bg-hm-canvas"
    >
      <div className="mx-auto grid max-w-[1160px] gap-12 px-6 py-20 lg:grid-cols-[0.85fr_1.15fr] lg:items-start">
        <div className="space-y-6 lg:sticky lg:top-24">
          <SectionHeading
            title="One Markdown source of truth for notes, tasks and verification"
            subtitle="No separate desktop notes app, no ad-hoc prompt files, no manual status sync across IDEs."
          />

          {/* Interactive Wikilink Threading specimen (DESIGN.md Originality Signature) */}
          <div className="rounded-[8px] border border-hm-border bg-hm-surface p-4">
            <div className="flex flex-wrap items-center gap-1.5 border-b border-hm-border pb-3">
              {(["cluster", "depends", "evidence"] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveLink(key)}
                  className={`rounded-[6px] px-2.5 py-1 font-mono text-[11px] transition-colors cursor-pointer ${activeLink === key
                    ? "bg-hm-accent text-hm-surface"
                    : "bg-hm-subtle text-hm-ink-muted hover:text-hm-ink"
                    }`}
                >
                  {key}
                </button>
              ))}
            </div>
            <div className="pt-3 space-y-1.5">
              <div className="font-mono text-[12px] font-medium text-hm-cobalt">
                {threadExamples[activeLink].label}
              </div>
              <p className="text-[13px] leading-[1.55] text-hm-ink-muted">
                {threadExamples[activeLink].summary}
              </p>
            </div>
          </div>
        </div>

        <dl className="divide-y divide-hm-border border-y border-hm-border">
          {specs.map((spec) => (
            <div
              key={spec.name}
              className="grid gap-2 py-5 sm:grid-cols-[1fr_auto] sm:items-baseline sm:gap-x-6"
            >
              <dt className="text-[15px] font-medium text-hm-ink">
                {spec.name}
              </dt>
              <dd className="font-mono text-[12px] text-hm-accent sm:text-right">
                {spec.mechanism}
              </dd>
              <dd className="text-[14px] leading-[1.6] text-hm-ink-muted sm:col-span-2">
                {spec.detail}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

/** Unified 2-pane CLI + Browser Workflow Workbench (replaces 01/02/03 card row). */
export function HowItWorksSection() {
  const [copied, setCopied] = useState(false);
  const terminalText = [
    "$ pnpm run setup",
    "? Choose workspace lane:  ❯ Personal Mode (Offline SQLite WAL)",
    "? Select IDEs to connect: ◉ Antigravity  ◉ Claude Code  ◉ Codex  ◉ Cursor",
    "                          ◉ Gemini CLI  ◉ OpenCode  ◉ ZCode",
    "✓ Connected 7 IDEs (.bak backups saved)",
    "$ pnpm run open",
    "Opening HiveMD in browser: http://hivemd.localhost:4310",
  ].join("\n");

  const handleCopy = () => {
    void navigator.clipboard?.writeText("pnpm run setup && pnpm run open").catch(() => undefined);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const rows = [
    {
      cmd: "pnpm run setup",
      desc: "Arrow-key lane picker for Personal (offline SQLite) or Team (Cloudflare D1 / Docker Postgres).",
    },
    {
      cmd: "pnpm run connect",
      desc: "Detects installed IDEs, saves .bak backups, and merges mcpServers.hivemd without touching other tools.",
    },
    {
      cmd: "pnpm run open",
      desc: "Opens http://hivemd.localhost:4310 natively via RFC 6761 — zero /etc/hosts or sudo required.",
    },
  ];

  return (
    <section
      id="how-it-works"
      className="scroll-mt-16 border-y border-hm-border bg-hm-surface py-20"
    >
      <div className="mx-auto max-w-[1160px] px-6">
        <SectionHeading
          title="Three commands from clone to first claimed task"
          subtitle="IDE agents do not scan open ports on their own; HiveMD detects their config files and registers itself safely."
        />

        <div className="mt-10 grid gap-8 lg:grid-cols-[1.15fr_0.85fr] lg:items-start">
          {/* Left: Terminal Transcript */}
          <div className="min-w-0 overflow-hidden rounded-[8px] border border-hm-border bg-hm-canvas">
            <div className="flex items-center justify-between border-b border-hm-border bg-hm-subtle px-4 py-2">
              <div className="flex items-center gap-2 font-mono text-[12px] text-hm-ink-muted">
                <Terminal className="h-3.5 w-3.5 text-hm-accent" />
                <span>hivemd-setup</span>
              </div>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 rounded-[6px] px-2 py-0.5 text-[11px] font-medium text-hm-ink-muted transition-colors hover:bg-hm-surface hover:text-hm-ink cursor-pointer"
              >
                {copied ? (
                  <Check className="h-3 w-3 text-hm-accent" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                {copied ? "Copied" : "Copy commands"}
              </button>
            </div>
            <pre className="p-4 font-mono text-[12px] leading-[1.7] text-hm-ink whitespace-pre-wrap break-words">
              <code>{terminalText}</code>
            </pre>
          </div>

          {/* Right: Hairline Command Breakdown */}
          <div className="divide-y divide-hm-border border-y border-hm-border">
            {rows.map((row) => (
              <div key={row.cmd} className="py-4 first:pt-3 last:pb-3">
                <code className="font-mono text-[13px] font-semibold text-hm-accent">
                  {row.cmd}
                </code>
                <p className="mt-1 text-[14px] leading-[1.6] text-hm-ink-muted">
                  {row.desc}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

export function ModesSection({
  onOpenDocs,
}: {
  onOpenDocs?: () => void;
}) {
  const personal = [
    "Offline SQLite WAL at <vault>/.hivemark/hivemark.db",
    "No login, no .env, no cloud account",
    "Atomic locks for agents on the same machine",
    "Stdio MCP — IDEs launch HiveMD on demand",
  ];
  const team = [
    "Cloudflare Workers + D1 on the free tier ($0/mo), or Docker + Postgres",
    "Scoped admin / agent / viewer tokens with live revocation",
    "Remote /api/mcp for every teammate's IDE",
    "Git-synced vault + shared D1 locks also supported",
  ];

  return (
    <section
      id="modes"
      className="scroll-mt-16 mx-auto max-w-[1160px] px-6 py-20"
    >
      <SectionHeading
        title="Start solo, switch to a team lane when you need it"
        subtitle="Team infrastructure stays strictly opt-in. Personal Mode never asks for credentials or cloud bindings."
      />

      <div className="mt-10 grid gap-6 lg:grid-cols-2">
        <article className="flex flex-col justify-between rounded-[8px] border border-hm-border bg-hm-surface p-6">
          <div>
            <div className="flex items-center justify-between border-b border-hm-border pb-4">
              <div className="flex items-center gap-2.5">
                <HardDrive className="h-4 w-4 text-hm-accent" />
                <h3 className="text-[16px] font-medium text-hm-ink">
                  Personal Mode
                </h3>
              </div>
              <Badge tone="accent">Default · SQLite WAL</Badge>
            </div>
            <ul className="mt-5 space-y-2.5">
              {personal.map((item) => (
                <li
                  key={item}
                  className="flex items-start gap-2.5 text-[14px] text-hm-ink"
                >
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-hm-accent" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
          <code className="mt-6 block rounded-[6px] border border-hm-border bg-hm-canvas px-3 py-2 font-mono text-[12px] text-hm-ink">
            $ pnpm run setup:personal
          </code>
        </article>

        <article className="flex flex-col justify-between rounded-[8px] border border-hm-border bg-hm-surface p-6">
          <div>
            <div className="flex items-center justify-between border-b border-hm-border pb-4">
              <div className="flex items-center gap-2.5">
                <Users className="h-4 w-4 text-hm-cobalt" />
                <h3 className="text-[16px] font-medium text-hm-ink">
                  Team Mode
                </h3>
              </div>
              <Badge tone="cobalt">Opt-in · D1 / Postgres</Badge>
            </div>
            <ul className="mt-5 space-y-2.5">
              {team.map((item) => (
                <li
                  key={item}
                  className="flex items-start gap-2.5 text-[14px] text-hm-ink"
                >
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-hm-cobalt" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
            <code className="rounded-[6px] border border-hm-border bg-hm-canvas px-3 py-2 font-mono text-[12px] text-hm-ink">
              $ pnpm run setup:cloudflare
            </code>
            {onOpenDocs && (
              <button
                type="button"
                onClick={onOpenDocs}
                className="inline-flex items-center gap-1 text-[13px] font-medium text-hm-accent hover:underline cursor-pointer"
              >
                Team setup guide
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </article>
      </div>
    </section>
  );
}

/** Hairline Security & Privacy specification ledger (replaces 3-col trust cards). */
export function TrustSection({
  onOpenLegal,
}: {
  onOpenLegal?: (page: LegalKind) => void;
}) {
  const boundaries = [
    {
      boundary: "Startup Policy",
      control:
        "Binding to 0.0.0.0 or a remote database (postgres://, d1://) with AUTH_MODE=local fails closed at startup.",
    },
    {
      boundary: "Scoped RBAC",
      control:
        "admin, agent, and viewer tokens are stored as SHA-256 hashes. Agent keys cannot overwrite tasks/*.md or delete notes.",
    },
    {
      boundary: "Sessions & CSRF",
      control:
        "Browser logins use HttpOnly; SameSite=Strict HMAC cookies with Origin and Sec-Fetch-Site checks on mutations.",
    },
    {
      boundary: "MCP & Assets",
      control:
        "Host/Origin allowlists block DNS rebinding, JSON-RPC is capped at 1 MB, and uploads check binary image magic bytes.",
    },
    {
      boundary: "Privacy",
      control:
        "Zero telemetry or analytics in Personal Mode. Team Mode runs exclusively inside your own Cloudflare or Postgres account.",
    },
  ];

  return (
    <section
      id="trust"
      className="scroll-mt-16 border-y border-hm-border bg-hm-surface py-20"
    >
      <div className="mx-auto max-w-[1160px] px-6">
        <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
          <SectionHeading
            title="Your notes stay on your machine unless you say so"
            subtitle="Every trust boundary is enforced in code and covered by automated security regression tests."
          />
          {onOpenLegal && (
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onOpenLegal("security")}
              >
                Security
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onOpenLegal("privacy")}
              >
                Privacy Policy
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onOpenLegal("terms")}
              >
                Terms
              </Button>
            </div>
          )}
        </div>

        <dl className="mt-10 divide-y divide-hm-border border-y border-hm-border">
          {boundaries.map((row) => (
            <div
              key={row.boundary}
              className="grid gap-2 py-4 sm:grid-cols-[200px_1fr] sm:items-baseline sm:gap-8"
            >
              <dt className="font-mono text-[13px] font-semibold text-hm-ink">
                {row.boundary}
              </dt>
              <dd className="text-[14px] leading-[1.6] text-hm-ink-muted">
                {row.control}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

function FaqItem({ q, children }: { q: string; children: ReactNode }) {
  return (
    <details className="hm-faq-details rounded-[8px] border border-hm-border bg-hm-surface open:border-hm-border-strong">
      <summary className="flex cursor-pointer items-center gap-2.5 px-4 py-3.5 text-[15px] font-medium text-hm-ink">
        <ChevronDown className="hm-faq-chevron h-4 w-4 shrink-0 text-hm-ink-muted" />
        <span>{q}</span>
      </summary>
      <div className="pl-10 pr-5 pb-4 text-[14px] leading-[1.65] text-hm-ink-muted">
        {children}
      </div>
    </details>
  );
}

export function FaqSection() {
  return (
    <section
      id="faq"
      aria-labelledby="faq-heading"
      className="scroll-mt-16 mx-auto max-w-[1160px] px-6 py-20"
    >
      <div className="grid gap-10 lg:grid-cols-[0.8fr_1.2fr]">
        <div className="max-w-[44ch]">
          <h2
            id="faq-heading"
            className="text-balance text-[28px] font-medium leading-[1.2] tracking-[-0.01em] text-hm-ink"
          >
            Questions people ask first
          </h2>
          <p className="mt-3 text-[15px] leading-[1.6] text-hm-ink-muted">
            Still stuck? The docs cover setup, MCP tools, and team deployment in
            detail.
          </p>
        </div>
        <div className="space-y-2.5">
          <FaqItem q="Do my IDE agents find HiveMD automatically?">
            Not on their own — IDEs only load MCP servers listed in their config
            files. HiveMD detects Antigravity, Claude Code, Codex, Cursor,
            Gemini CLI, OpenCode, and ZCode, then registers itself with{" "}
            <code className="font-mono text-hm-ink">pnpm run connect</code> or
            the setup wizard. Existing servers are kept and a{" "}
            <code className="font-mono text-hm-ink">.bak</code> is saved first.
          </FaqItem>
          <FaqItem q="Do I need a cloud account or Docker?">
            No. Personal Mode runs entirely offline on SQLite. A Cloudflare
            account is only needed if you choose the free Team lane, and Docker
            only for the self-hosted Postgres option.
          </FaqItem>
          <FaqItem q="How does team sync work?">
            Tasks, locks, the link graph, and tokens live in a shared database —
            Cloudflare D1 or Postgres. On the Cloudflare lane the Markdown
            files live there too; otherwise keep them in Git and share only the
            locks.
          </FaqItem>
          <FaqItem q="Can an agent mark a task done without proof?">
            No. <code className="font-mono text-hm-ink">complete_task</code>{" "}
            verifies the Git commit and a passing test summary before it writes
            the Evidence section and unlocks dependent tasks.
          </FaqItem>
          <FaqItem q="Is it free and open source?">
            Yes — MIT licensed. The Cloudflare Workers + D1 team setup runs on
            the free tier.
          </FaqItem>
        </div>
      </div>
    </section>
  );
}

export function FinalCta({
  onOpenDashboard,
  onOpenDocs,
}: {
  onOpenDashboard: () => void;
  onOpenDocs?: () => void;
}) {
  return (
    <section className="border-t border-hm-border bg-hm-surface">
      <div className="mx-auto flex max-w-[1160px] flex-col items-start justify-between gap-6 px-6 py-16 md:flex-row md:items-center">
        <div className="max-w-[52ch]">
          <h2 className="text-balance text-[28px] font-medium leading-[1.2] tracking-[-0.01em] text-hm-ink">
            Give your coding agents a shared memory
          </h2>
          <p className="mt-2.5 text-[15px] leading-[1.6] text-hm-ink-muted">
            Open the live dashboard, or read the docs and connect your IDEs in
            about a minute.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" size="md" onClick={onOpenDashboard}>
            Open Dashboard
            <ArrowRight className="h-4 w-4" />
          </Button>
          {onOpenDocs && (
            <Button variant="secondary" size="md" onClick={onOpenDocs}>
              Read the Docs
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}

export function LandingFooter({
  onOpenDocs,
  onOpenLegal,
  onOpenChangelog,
}: {
  onOpenDocs?: () => void;
  onOpenLegal?: (page: LegalKind) => void;
  onOpenChangelog?: () => void;
}) {
  const linkClass = "hover:text-hm-ink cursor-pointer transition-colors";
  return (
    <footer className="relative overflow-hidden border-t border-hm-border bg-hm-canvas">
      <div className="relative z-10 mx-auto max-w-[1160px] px-6 pt-12 pb-6">
        <div className="grid gap-10 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
          <div className="max-w-[34ch]">
            <div className="flex items-center gap-2.5 text-[15px] font-semibold text-hm-ink">
              <BrandMark className="h-6 w-6" />
              HiveMD
            </div>
            <p className="mt-3 text-[13px] leading-[1.6] text-hm-ink-muted">
              Built-in Markdown vault and multi-agent MCP coordinator for
              Antigravity, Claude Code, Codex, Cursor, Gemini CLI, OpenCode, and
              ZCode.
            </p>
          </div>

          <nav
            aria-label="Product"
            className="space-y-2.5 text-[13px] text-hm-ink-muted"
          >
            <div className="text-[12px] font-medium text-hm-ink">
              Product
            </div>
            <a href="#features" className={`block ${linkClass}`}>
              Features
            </a>
            <a href="#modes" className={`block ${linkClass}`}>
              Personal &amp; Team
            </a>
            <a href="#faq" className={`block ${linkClass}`}>
              FAQ
            </a>
            {onOpenDocs && (
              <button
                type="button"
                onClick={onOpenDocs}
                className={`block ${linkClass}`}
              >
                Documentation
              </button>
            )}
            {onOpenChangelog && (
              <button
                type="button"
                onClick={onOpenChangelog}
                className={`block ${linkClass}`}
              >
                Changelog
              </button>
            )}
          </nav>

          <nav
            aria-label="Trust"
            className="space-y-2.5 text-[13px] text-hm-ink-muted"
          >
            <div className="text-[12px] font-medium text-hm-ink">
              Trust
            </div>
            {onOpenLegal && (
              <>
                <button
                  type="button"
                  onClick={() => onOpenLegal("security")}
                  className={`block ${linkClass}`}
                >
                  Security
                </button>
                <button
                  type="button"
                  onClick={() => onOpenLegal("privacy")}
                  className={`block ${linkClass}`}
                >
                  Privacy Policy
                </button>
                <button
                  type="button"
                  onClick={() => onOpenLegal("terms")}
                  className={`block ${linkClass}`}
                >
                  Terms &amp; Conditions
                </button>
              </>
            )}
          </nav>

          <nav
            aria-label="Community"
            className="space-y-2.5 text-[13px] text-hm-ink-muted"
          >
            <div className="text-[12px] font-medium text-hm-ink">
              Community
            </div>
            <a
              href="https://github.com/pyaephyomaungdev/HiveMD"
              target="_blank"
              rel="noopener noreferrer"
              className={`block ${linkClass}`}
            >
              GitHub
            </a>
            <a
              href="https://pyaephyomaung.dev"
              target="_blank"
              rel="noopener noreferrer"
              className={`block ${linkClass}`}
            >
              pyaephyomaung.dev
            </a>
          </nav>
        </div>

        <div className="mt-10 flex flex-col items-center sm:items-start justify-between gap-3 border-t border-hm-border pt-6 text-[13px] text-hm-ink-muted sm:flex-row sm:items-center">
          <span>MIT License · © 2026 Pyae Phyo Maung</span>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href="https://github.com/sponsors/pyaephyomaungdev"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-hm-border bg-hm-surface px-3 text-[12px] font-medium text-hm-ink transition-colors hover:border-hm-border-strong hover:bg-hm-subtle"
            >
              <Heart className="h-3.5 w-3.5 text-hm-ink-muted" />
              Sponsor
            </a>
            <a
              href="https://www.buymeacoffee.com/pyaephyomaa"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-hm-border bg-hm-surface px-3 text-[12px] font-medium text-hm-ink transition-colors hover:border-hm-border-strong hover:bg-hm-subtle"
            >
              <Coffee className="h-3.5 w-3.5 text-hm-ink-muted" />
              Buy Me a Coffee
            </a>
          </div>
        </div>
      </div>

      <div
        aria-hidden="true"
        className="pointer-events-none select-none overflow-hidden px-6 pt-4 text-center"
        style={{
          maskImage:
            "linear-gradient(to bottom, rgba(0, 0, 0, 0.92) 0%, rgba(0, 0, 0, 0.35) 60%, transparent 100%)",
          WebkitMaskImage:
            "linear-gradient(to bottom, rgba(0, 0, 0, 0.92) 0%, rgba(0, 0, 0, 0.35) 60%, transparent 100%)",
        }}
      >
        <div className="mx-auto mb-0 sm:-mb-2 max-w-[1160px] whitespace-nowrap text-[clamp(1.55rem,7.6vw,6.85rem)] font-medium leading-[0.9] tracking-[-0.03em] text-hm-ink/[0.13]">
          Pyae Phyo Maung
        </div>
      </div>
    </footer>
  );
}
