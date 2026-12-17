import { ArrowRight } from "lucide-react";
import { useState } from "react";
import { AgentLogoInlineSvg, type AgentBrandId } from "@/components/ui/agent-logos";
import { BrandMark } from "@/components/ui/brand-mark";
import { Button } from "@/components/ui/button";
import {
  FaqSection,
  FeaturesSection,
  FinalCta,
  HeroBoardPreview,
  HowItWorksSection,
  InstallCommand,
  LandingFooter,
  ModesSection,
  TrustSection,
  WorksWithRow,
  type LegalKind,
} from "@/components/landing/LandingSections";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ThemeToggle } from "@/components/ui/theme-toggle";

export interface LandingPageProps {
  onOpenDashboard: () => void;
  onOpenDocs?: () => void;
  onOpenLegal?: (page: LegalKind) => void;
  onOpenChangelog?: () => void;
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
  onOpenChangelog,
}: LandingPageProps) {
  const [activeTab, setActiveTab] = useState<EngineTab>("subgraph");

  const currentEngine = ENGINE_TABS[activeTab];

  return (
    <div className="min-h-screen bg-hm-canvas pt-16 text-hm-ink">
      {/* Header */}
      <header className="fixed top-0 inset-x-0 z-50 h-16 border-b border-hm-border bg-hm-surface">
        <div className="mx-auto flex h-full max-w-[1160px] items-center justify-between px-6">
          <a href="/" className="flex items-center gap-2.5 text-[15px] font-medium text-hm-ink">
            <BrandMark className="h-6 w-6" />
            <span>HiveMD</span>
          </a>
          <nav className="hidden items-center gap-7 text-[14px] font-medium text-hm-ink-muted md:flex">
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
          <div className="flex items-center gap-2.5">
            <ThemeToggle />
            <Button variant="primary" size="md" onClick={onOpenDashboard}>
              {import.meta.env.VITE_DEMO_SITE === "true"
                ? "Try Live Example"
                : "Open Dashboard"}
              <ArrowRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </header>

      {/* Screen 1: split hero, copy left and the board with evidence right */}
      <section className="flex min-h-[calc(100dvh-4rem)] flex-col">
        <div className="mx-auto grid w-full max-w-[1160px] flex-1 items-center gap-12 px-6 py-16 lg:grid-cols-2 lg:gap-14">
          <div className="hm-hero-enter">
            <h1 className="text-balance text-[clamp(2.5rem,4.2vw,3.5rem)] font-medium leading-[1.06] tracking-[-0.03em] text-hm-ink">
              Built-in Markdown vault for every coding agent
            </h1>
            <p className="mt-6 max-w-[36rem] text-[18px] leading-[1.6] text-hm-ink-muted">
              One local vault where your agents claim tasks with atomic locks,
              read only the notes linked to their task, and finish with a
              verified commit and passing tests.
            </p>
            <div className="mt-10 flex flex-wrap items-center gap-3">
              <Button variant="primary" size="lg" onClick={onOpenDashboard}>
                {import.meta.env.VITE_DEMO_SITE === "true"
                  ? "Try Live Example"
                  : "Open Dashboard"}
                <ArrowRight className="h-4 w-4" />
              </Button>
              <InstallCommand />
            </div>
          </div>
          <HeroBoardPreview />
        </div>
        <div className="border-t border-hm-border px-6 py-6">
          <WorksWithRow />
        </div>
      </section>

      <FeaturesSection />

      {/* Screen 2: Multi-Agent Blackboard Architecture Diagram */}
      <section id="architecture" className="scroll-mt-16 border-y border-hm-border bg-hm-surface py-20">
        <div className="mx-auto max-w-[1160px] px-6">
          <div className="max-w-[58ch]">
            <h2 className="text-[28px] font-medium leading-[1.2] tracking-[-0.01em] text-hm-ink">
              Seven coding agents, one Markdown source of truth
            </h2>
            <p className="mt-2.5 text-[15px] leading-[1.6] text-hm-ink-muted">
              Every agent connects over MCP with its own identity. HiveMD
              serializes task claims atomically and syncs every Markdown change
              to the built-in vault and graph in real time.
            </p>
          </div>

          <div className="mt-10 rounded-[10px] border border-hm-border bg-hm-canvas p-6">
            <svg
              viewBox="0 0 980 348"
              className="w-full h-auto"
              role="img"
              aria-label="HiveMD multi-agent blackboard architecture diagram"
            >
              {/* Left Agent Nodes */}
              {(
                [
                  { y: 16, brand: "antigravity", label: "Antigravity" },
                  { y: 62, brand: "claude-code", label: "Claude Code" },
                  { y: 108, brand: "cursor", label: "Cursor" },
                  { y: 154, brand: "zcode", label: "ZCode" },
                  { y: 200, brand: "codex", label: "Codex" },
                  { y: 246, brand: "gemini-cli", label: "Gemini CLI" },
                  { y: 292, brand: "opencode", label: "OpenCode" },
                ] satisfies Array<{
                  y: number;
                  brand: AgentBrandId;
                  label: string;
                }>
              ).map((agent) => (
                <g key={agent.label}>
                  <path
                    d={`M 212 ${agent.y + 19} C 294 ${agent.y + 19}, 310 174, 388 174`}
                    fill="none"
                    stroke="var(--hm-accent)"
                    strokeWidth="1.5"
                    className="hm-pulse-line"
                  />
                  <rect
                    x="16"
                    y={agent.y}
                    width="196"
                    height="38"
                    rx="7"
                    fill="var(--hm-surface)"
                    stroke="var(--hm-border)"
                    strokeWidth="1.5"
                  />
                  <AgentLogoInlineSvg brand={agent.brand} x={26} y={agent.y + 10} size={18} />
                  <text
                    x="52"
                    y={agent.y + 19}
                    dominantBaseline="central"
                    fill="var(--hm-ink)"
                    fontSize="13"
                    fontWeight="600"
                    fontFamily="Plus Jakarta Sans, sans-serif"
                  >
                    {agent.label}
                  </text>
                </g>
              ))}

              {/* Center Hub: HiveMD MCP */}
              <rect
                x="388"
                y="126"
                width="184"
                height="96"
                rx="10"
                fill="var(--hm-surface)"
                stroke="var(--hm-accent)"
                strokeWidth="2"
              />
              <text
                x="480"
                y="162"
                textAnchor="middle"
                fill="var(--hm-ink)"
                fontSize="14"
                fontWeight="600"
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                HiveMD MCP
              </text>
              <text
                x="480"
                y="182"
                textAnchor="middle"
                fill="var(--hm-ink-muted)"
                fontSize="11"
                fontFamily="JetBrains Mono, monospace"
              >
                Atomic Lock + Gate
              </text>
              <text
                x="480"
                y="200"
                textAnchor="middle"
                fill="var(--hm-accent)"
                fontSize="11"
                fontFamily="JetBrains Mono, monospace"
              >
                14 MCP Tools
              </text>

              {/* Right Outputs */}
              <path
                d="M 572 156 C 626 156, 642 106, 696 106"
                fill="none"
                stroke="var(--hm-cobalt)"
                strokeWidth="1.5"
                className="hm-pulse-line"
              />
              <path
                d="M 572 174 L 696 174"
                fill="none"
                stroke="var(--hm-ink)"
                strokeWidth="1.5"
              />
              <path
                d="M 572 192 C 626 192, 642 242, 696 242"
                fill="none"
                stroke="var(--hm-amber)"
                strokeWidth="1.5"
                className="hm-pulse-line"
              />

              {[
                {
                  y: 78,
                  title: "Built-in Vault (.md)",
                  sub: "/tasks /knowledge /clusters",
                  stroke: "var(--hm-cobalt)",
                },
                {
                  y: 146,
                  title: "SQLite WAL / D1 / Postgres",
                  sub: "Local-first or free team sync",
                  stroke: "var(--hm-ink)",
                },
                {
                  y: 214,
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
                    fontSize="11"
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
                  className={`px-4 py-3 text-[13px] font-medium transition-colors cursor-pointer ${activeTab === key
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
                <pre className="p-4 font-mono text-[13px] leading-[1.6] text-hm-ink">
                  <code>{currentEngine.code}</code>
                </pre>
              </ScrollArea>
            </div>
          </div>

          <div className="space-y-5 pt-2">
            <h2 className="text-[28px] font-medium leading-[1.2] tracking-[-0.01em] text-hm-ink">
              Deterministic handoffs between agents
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
      <LandingFooter
        onOpenDocs={onOpenDocs}
        onOpenLegal={onOpenLegal}
        onOpenChangelog={onOpenChangelog}
      />
    </div>
  );
}
