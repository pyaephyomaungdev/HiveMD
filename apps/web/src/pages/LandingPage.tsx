import { ArrowRight, CheckCircle2, FileCode2, GitCommitHorizontal, Lock } from "lucide-react";
import { useState } from "react";
import { AgentLogoInlineSvg, type AgentBrandId } from "@/components/ui/agent-logos";
import { Badge } from "@/components/ui/badge";
import { BrandMark } from "@/components/ui/brand-mark";
import { Button } from "@/components/ui/button";
import {
  FaqSection,
  FeaturesSection,
  FinalCta,
  HeroExtras,
  HowItWorksSection,
  LandingFooter,
  ModesSection,
  TrustSection,
  type LegalKind,
} from "@/components/landing/LandingSections";
import { ScrollArea } from "@/components/ui/scroll-area";

export interface LandingPageProps {
  onOpenDashboard: () => void;
  onOpenDocs?: () => void;
  onOpenLegal?: (page: LegalKind) => void;
}

type EngineTab = "subgraph" | "autotier" | "evidence";

const ENGINE_TABS: Record<
  EngineTab,
  {
    label: string;
    title: string;
    summary: string;
    code: string;
  }
> = {
  subgraph: {
    label: "Graph Subgraph",
    title: "Read only the 1-hop cluster around the task",
    summary:
      "HiveMD indexes [[wikilinks]] and frontmatter edges into a local graph. Calling get_graph_context(task_id, depth=1) returns only connected cluster hubs, dependencies, and architecture notes.",
    code: `// get_graph_context({ task_id: "TASK-042", depth: 1 })
{
  "taskId": "TASK-042",
  "nodes": ["task-042", "module-auth", "auth-schema", "i18n-guide"],
  "documents": 4,
  "charsUsed": 1840 // 94% smaller than full vault scan
}`,
  },
  autotier: {
    label: "Auto-Tier Router",
    title: "Route tasks to the right model tier across providers",
    summary:
      "Pricing syncs every 24h from OpenRouter and LiteLLM into .hivemark/model-cache.json. Low (<$1/1M), Medium ($1-$5/1M), and High (>$5/1M) tiers map preferred models across Google, Anthropic, xAI, and Z.AI.",
    code: `// preferred_model: "gemini-4-hydrogen" (Tier 3 High)
antigravity  -> google/gemini-4-hydrogen
claude-code  -> anthropic/claude-opus-4
cursor-grok  -> x-ai/grok-4
zcode        -> z-ai/glm-4.5-pro`,
  },
  evidence: {
    label: "Evidence Gate",
    title: "Block done status until Git commit and tests pass",
    summary:
      "No agent can self-report completion with a vague 'tests passed'. HiveMD verifies the commit SHA directly via git and rejects placeholder test summaries before updating ## Evidence.",
    code: `// complete_task({ task_id: "TASK-042", evidence })
✓ git rev-parse --verify a1b2c3d^{commit}  (3 files changed)
✓ pnpm test -> 16 passed (16) (exit 0)
-> status: done | unlocked: ["TASK-043"]`,
  },
};

export function LandingPage({
  onOpenDashboard,
  onOpenDocs,
  onOpenLegal,
}: LandingPageProps) {
  const [selectedHeroTask, setSelectedHeroTask] = useState<"TASK-040" | "TASK-042" | "TASK-043">("TASK-042");
  const [hoveredHeroTask, setHoveredHeroTask] = useState<"TASK-040" | "TASK-042" | "TASK-043" | null>(null);
  const [activeTab, setActiveTab] = useState<EngineTab>("subgraph");

  const currentEngine = ENGINE_TABS[activeTab];
  const focusedTask = hoveredHeroTask ?? selectedHeroTask;
  const isLinkedPair = (taskId: "TASK-040" | "TASK-042" | "TASK-043") => {
    if (focusedTask === "TASK-042" || focusedTask === "TASK-043") {
      return taskId === "TASK-042" || taskId === "TASK-043";
    }
    return taskId === focusedTask;
  };

  return (
    <div className="min-h-screen bg-hm-canvas pt-16 text-hm-ink">
      {/* Header */}
      <header className="fixed top-0 inset-x-0 z-50 h-16 border-b border-hm-border bg-hm-surface">
        <div className="mx-auto flex h-full max-w-[1160px] items-center justify-between px-6">
          <a href="/" className="flex items-center gap-2.5 text-[15px] font-semibold tracking-tight text-hm-ink">
            <BrandMark className="h-6 w-6" />
            <span>HiveMD</span>
          </a>
          <nav className="hidden items-center gap-7 text-[13.5px] font-medium text-hm-ink-muted md:flex">
            <a href="#features" className="hover:text-hm-ink">
              Features
            </a>
            <a href="#architecture" className="hover:text-hm-ink">
              Architecture
            </a>
            <a href="#how-it-works" className="hover:text-hm-ink">
              How it works
            </a>
            <a href="#modes" className="hover:text-hm-ink">
              Personal &amp; Team
            </a>
            <a href="#faq" className="hover:text-hm-ink">
              FAQ
            </a>
            {onOpenDocs && (
              <button
                type="button"
                onClick={onOpenDocs}
                className="hover:text-hm-ink cursor-pointer"
              >
                Docs
              </button>
            )}
          </nav>
          <Button variant="primary" size="md" onClick={onOpenDashboard}>
            Open Dashboard
            <ArrowRight className="h-4 w-4" />
          </Button>
        </div>
      </header>

      {/* Screen 1: Hero + Live HTML App Frame */}
      <section className="mx-auto flex min-h-[calc(100dvh-4rem)] max-w-[1160px] items-center px-6 py-12 lg:py-16">
        <div className="grid w-full items-center gap-12 lg:grid-cols-[1fr_1.22fr]">
          <div className="hm-hero-enter min-w-0 space-y-6">
            <h1 className="text-[clamp(2.25rem,4.1vw,3.35rem)] font-bold leading-[1.08] tracking-[-0.03em] text-hm-ink">
              Built-in Markdown vault for every coding agent.
            </h1>
            <p className="max-w-[52ch] text-[16px] leading-[1.6] text-hm-ink-muted">
              HiveMD gives Antigravity, Claude Code, Cursor, and ZCode a
              self-contained local Markdown vault with split editor/preview,
              backlinks, atomic task locks, and verified completion gates.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button variant="primary" size="md" onClick={onOpenDashboard}>
                Open Dashboard
                <ArrowRight className="h-4 w-4" />
              </Button>
              <a
                href="#architecture"
                className="inline-flex h-9 items-center rounded-[6px] border border-hm-border bg-hm-surface px-4 text-[13px] font-medium text-hm-ink hover:border-hm-border-strong hover:bg-hm-subtle"
              >
                View Architecture
              </a>
            </div>
            <HeroExtras />
          </div>

          {/* Real Live HTML app-frame */}
          <div
            className="hm-hero-enter min-w-0 rounded-[10px] border border-hm-border bg-hm-surface overflow-hidden"
            aria-label="Interactive HiveMD board preview"
          >
            <div className="flex items-center justify-between border-b border-hm-border bg-hm-subtle px-4 py-2.5">
              <div className="flex items-center gap-2 text-[12px] font-medium text-hm-ink-muted">
                <FileCode2 className="h-3.5 w-3.5 text-hm-accent" />
                <span className="font-mono text-hm-ink">/my-project-vault</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-[11px] tabular-nums text-hm-amber-ink">
                  lease 28m
                </span>
                <Badge tone="accent">SQLite WAL</Badge>
              </div>
            </div>

            <div className="grid gap-3 p-4 sm:grid-cols-3">
              {/* Ready */}
              <div className="min-w-0 rounded-[8px] border border-hm-border bg-hm-canvas p-2.5">
                <div className="mb-2 flex items-center justify-between text-[11.5px] font-semibold text-hm-ink-muted">
                  <span>READY</span>
                  <span className="font-mono tabular-nums">1</span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedHeroTask("TASK-042")}
                  onMouseEnter={() => setHoveredHeroTask("TASK-042")}
                  onMouseLeave={() => setHoveredHeroTask(null)}
                  className={`hm-card-recede w-full min-w-0 overflow-hidden rounded-[6px] border p-2.5 text-left cursor-pointer ${
                    selectedHeroTask === "TASK-042"
                      ? "border-hm-accent bg-hm-surface"
                      : "border-hm-border bg-hm-surface hover:border-hm-border-strong"
                  } ${isLinkedPair("TASK-042") ? "opacity-100" : "opacity-45"}`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="font-mono text-[11px] font-semibold text-hm-ink">
                      TASK-042
                    </span>
                    <Badge tone="accent">T1 Low</Badge>
                  </div>
                  <p className="mt-1.5 break-words text-[12.5px] font-medium leading-snug text-hm-ink">
                    Move login validation messages to i18n JSON
                  </p>
                  <span className="mt-2 block max-w-full truncate rounded bg-hm-cobalt-tint px-1.5 py-0.5 font-mono text-[10.5px] text-hm-cobalt">
                    [[module-auth]]
                  </span>
                </button>
              </div>

              {/* Backlog */}
              <div className="min-w-0 rounded-[8px] border border-hm-border bg-hm-canvas p-2.5">
                <div className="mb-2 flex items-center justify-between text-[11.5px] font-semibold text-hm-ink-muted">
                  <span>BACKLOG</span>
                  <span className="font-mono tabular-nums">1</span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedHeroTask("TASK-043")}
                  onMouseEnter={() => setHoveredHeroTask("TASK-043")}
                  onMouseLeave={() => setHoveredHeroTask(null)}
                  className={`hm-card-recede w-full min-w-0 overflow-hidden rounded-[6px] border p-2.5 text-left cursor-pointer ${
                    selectedHeroTask === "TASK-043"
                      ? "border-hm-accent bg-hm-surface"
                      : "border-hm-border bg-hm-surface hover:border-hm-border-strong"
                  } ${isLinkedPair("TASK-043") ? "opacity-100" : "opacity-45"}`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="font-mono text-[11px] font-semibold text-hm-ink">
                      TASK-043
                    </span>
                    <Lock className="h-3.5 w-3.5 shrink-0 text-hm-ink-muted" />
                  </div>
                  <p className="mt-1.5 break-words text-[12.5px] font-medium leading-snug text-hm-ink">
                    Add E2E locale switch test for login
                  </p>
                  <span className="mt-2 block truncate font-mono text-[10.5px] text-hm-ink-muted">
                    waits: [[TASK-042]]
                  </span>
                </button>
              </div>

              {/* Done */}
              <div className="min-w-0 rounded-[8px] border border-hm-border bg-hm-canvas p-2.5">
                <div className="mb-2 flex items-center justify-between text-[11.5px] font-semibold text-hm-ink-muted">
                  <span>DONE</span>
                  <span className="font-mono tabular-nums">1</span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedHeroTask("TASK-040")}
                  onMouseEnter={() => setHoveredHeroTask("TASK-040")}
                  onMouseLeave={() => setHoveredHeroTask(null)}
                  className={`hm-card-recede w-full min-w-0 overflow-hidden rounded-[6px] border p-2.5 text-left cursor-pointer ${
                    selectedHeroTask === "TASK-040"
                      ? "border-hm-accent bg-hm-surface"
                      : "border-hm-border bg-hm-surface hover:border-hm-border-strong"
                  } ${isLinkedPair("TASK-040") ? "opacity-100" : "opacity-45"}`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="font-mono text-[11px] font-semibold text-hm-ink">
                      TASK-040
                    </span>
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-hm-accent" />
                  </div>
                  <p className="mt-1.5 break-words text-[12.5px] font-medium leading-snug text-hm-ink">
                    Define canonical auth error keys
                  </p>
                  <div className="mt-2 flex min-w-0 items-center gap-1 font-mono text-[10px] text-hm-accent">
                    <GitCommitHorizontal className="h-3 w-3 shrink-0" />
                    <span className="truncate">a1b2c3d · 12 pass</span>
                  </div>
                </button>
              </div>
            </div>

            <div className="border-t border-hm-border bg-hm-subtle/60 px-4 py-2.5 text-[12px] text-hm-ink-muted flex items-center justify-between">
              <span>
                Thread:{" "}
                <strong className="font-mono text-hm-ink">
                  {focusedTask === "TASK-042" || focusedTask === "TASK-043"
                    ? "[[TASK-042]] → [[TASK-043]]"
                    : "[[TASK-040]]"}
                </strong>
              </span>
              <span className="font-mono text-[11px]">
                tasks/{selectedHeroTask}.md
              </span>
            </div>
          </div>
        </div>
      </section>

      <FeaturesSection />

      {/* Screen 2: Multi-Agent Blackboard Architecture Diagram */}
      <section id="architecture" className="scroll-mt-16 border-y border-hm-border bg-hm-surface py-20">
        <div className="mx-auto max-w-[1160px] px-6">
          <div className="max-w-[58ch]">
            <h2 className="text-[28px] font-bold tracking-[-0.02em] text-hm-ink">
              Four IDE agents, one Markdown source of truth.
            </h2>
            <p className="mt-2.5 text-[15px] leading-[1.6] text-hm-ink-muted">
              Every agent connects over MCP with its own identity. HiveMD
              serializes task claims atomically and syncs every Markdown change
              to the built-in vault and graph in real time.
            </p>
          </div>

          <div className="mt-10 rounded-[10px] border border-hm-border bg-hm-canvas p-6">
            <svg
              viewBox="0 0 980 280"
              className="w-full h-auto"
              role="img"
              aria-label="HiveMD multi-agent blackboard architecture diagram"
            >
              {/* Left Agent Nodes */}
              {(
                [
                  { y: 24, brand: "antigravity", label: "Antigravity", sub: "google / gemini" },
                  { y: 88, brand: "claude-code", label: "Claude Code", sub: "anthropic / claude" },
                  { y: 152, brand: "cursor", label: "Cursor", sub: "xai / grok" },
                  { y: 216, brand: "zcode", label: "ZCode", sub: "zai / glm" },
                ] satisfies Array<{
                  y: number;
                  brand: AgentBrandId;
                  label: string;
                  sub: string;
                }>
              ).map((agent) => (
                <g key={agent.label}>
                  <path
                    d={`M 212 ${agent.y + 22} C 294 ${agent.y + 22}, 310 140, 388 140`}
                    fill="none"
                    stroke="var(--hm-accent)"
                    strokeWidth="1.5"
                    className="hm-pulse-line"
                  />
                  <rect
                    x="16"
                    y={agent.y}
                    width="196"
                    height="44"
                    rx="7"
                    fill="var(--hm-surface)"
                    stroke="var(--hm-border)"
                    strokeWidth="1.5"
                  />
                  <AgentLogoInlineSvg brand={agent.brand} x={26} y={agent.y + 13} size={18} />
                  <text
                    x="52"
                    y={agent.y + 19}
                    fill="var(--hm-ink)"
                    fontSize="13"
                    fontWeight="600"
                    fontFamily="Plus Jakarta Sans, sans-serif"
                  >
                    {agent.label}
                  </text>
                  <text
                    x="52"
                    y={agent.y + 34}
                    fill="var(--hm-ink-muted)"
                    fontSize="10.5"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {agent.sub}
                  </text>
                </g>
              ))}

              {/* Center Hub: HiveMD MCP */}
              <rect
                x="388"
                y="92"
                width="184"
                height="96"
                rx="10"
                fill="var(--hm-surface)"
                stroke="var(--hm-accent)"
                strokeWidth="2"
              />
              <text
                x="480"
                y="128"
                textAnchor="middle"
                fill="var(--hm-ink)"
                fontSize="14"
                fontWeight="700"
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                HiveMD MCP
              </text>
              <text
                x="480"
                y="148"
                textAnchor="middle"
                fill="var(--hm-ink-muted)"
                fontSize="11"
                fontFamily="JetBrains Mono, monospace"
              >
                Atomic Lock + Gate
              </text>
              <text
                x="480"
                y="166"
                textAnchor="middle"
                fill="var(--hm-accent)"
                fontSize="11"
                fontFamily="JetBrains Mono, monospace"
              >
                11 MCP Tools
              </text>

              {/* Right Outputs */}
              <path
                d="M 572 122 C 626 122, 642 72, 696 72"
                fill="none"
                stroke="var(--hm-cobalt)"
                strokeWidth="1.5"
                className="hm-pulse-line"
              />
              <path
                d="M 572 140 L 696 140"
                fill="none"
                stroke="var(--hm-ink)"
                strokeWidth="1.5"
              />
              <path
                d="M 572 158 C 626 158, 642 208, 696 208"
                fill="none"
                stroke="var(--hm-amber)"
                strokeWidth="1.5"
                className="hm-pulse-line"
              />

              {[
                {
                  y: 44,
                  title: "Built-in Vault (.md)",
                  sub: "/tasks /knowledge /clusters",
                  stroke: "var(--hm-cobalt)",
                },
                {
                  y: 112,
                  title: "SQLite WAL / D1 / Postgres",
                  sub: "Local-first or free team sync",
                  stroke: "var(--hm-ink)",
                },
                {
                  y: 180,
                  title: "Web Dashboard + WS",
                  sub: "Kanban, Graph & Evidence",
                  stroke: "var(--hm-amber)",
                },
              ].map((out) => (
                <g key={out.title}>
                  <rect
                    x="696"
                    y={out.y}
                    width="268"
                    height="56"
                    rx="8"
                    fill="var(--hm-surface)"
                    stroke={out.stroke}
                    strokeWidth="1.5"
                  />
                  <text
                    x="712"
                    y={out.y + 24}
                    fill="var(--hm-ink)"
                    fontSize="13"
                    fontWeight="600"
                    fontFamily="Plus Jakarta Sans, sans-serif"
                  >
                    {out.title}
                  </text>
                  <text
                    x="712"
                    y={out.y + 41}
                    fill="var(--hm-ink-muted)"
                    fontSize="10.5"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {out.sub}
                  </text>
                </g>
              ))}
            </svg>
          </div>
        </div>
      </section>

      {/* Screen 3: Core Engines Interactive Proof */}
      <section id="engines" className="scroll-mt-16 mx-auto max-w-[1160px] px-6 py-20">
        <div className="grid gap-10 lg:grid-cols-[1.2fr_0.9fr] lg:items-start">
          <div className="min-w-0 rounded-[10px] border border-hm-border bg-hm-surface overflow-hidden">
            <div className="flex border-b border-hm-border bg-hm-subtle">
              {(Object.keys(ENGINE_TABS) as EngineTab[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveTab(key)}
                  className={`px-4 py-3 text-[13px] font-medium transition-colors cursor-pointer ${
                    activeTab === key
                      ? "bg-hm-surface text-hm-ink border-b-2 border-hm-accent"
                      : "text-hm-ink-muted hover:text-hm-ink"
                  }`}
                >
                  {ENGINE_TABS[key].label}
                </button>
              ))}
            </div>
            <div className="p-6">
              <h3 className="text-[18px] font-semibold text-hm-ink">
                {currentEngine.title}
              </h3>
              <p className="mt-2 text-[14px] leading-[1.6] text-hm-ink-muted">
                {currentEngine.summary}
              </p>
              <ScrollArea
                orientation="horizontal"
                className="mt-4 rounded-[8px] border border-hm-border bg-hm-canvas"
              >
                <pre className="p-4 font-mono text-[12.5px] leading-[1.6] text-hm-ink">
                  <code>{currentEngine.code}</code>
                </pre>
              </ScrollArea>
            </div>
          </div>

          <div className="space-y-5 pt-2">
            <h2 className="text-[28px] font-bold tracking-[-0.02em] text-hm-ink">
              Built for deterministic handoffs, not prompt chaos.
            </h2>
            <p className="text-[15px] leading-[1.65] text-hm-ink-muted">
              Every task claim takes an atomic lock with a 30-minute lease. If an
              agent crashes, the lock expires automatically. When a task
              finishes with real Git and test evidence, dependent backlog tasks
              promote to ready on their own.
            </p>
            <div className="border-t border-hm-border pt-4 flex items-center justify-between text-[13px] text-hm-ink-muted">
              <span>Zero Docker required locally</span>
              <span className="font-mono text-hm-ink">.hivemark/hivemark.db</span>
            </div>
          </div>
        </div>
      </section>

      <HowItWorksSection />
      <ModesSection onOpenDocs={onOpenDocs} />
      <TrustSection onOpenLegal={onOpenLegal} />
      <FaqSection />
      <FinalCta onOpenDashboard={onOpenDashboard} onOpenDocs={onOpenDocs} />
      <LandingFooter onOpenDocs={onOpenDocs} onOpenLegal={onOpenLegal} />
    </div>
  );
}
