import { ArrowRight } from "lucide-react";
import { AgentLogoInlineSvg, type AgentBrandId } from "@/components/ui/agent-logos";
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
import { WORKSPACE_LABEL } from "@/data/site";

export interface LandingPageProps {
  onOpenDashboard: () => void;
  onOpenDocs?: () => void;
  onOpenLegal?: (page: LegalKind) => void;
  onOpenChangelog?: () => void;
}

export function LandingPage({
  onOpenDashboard,
  onOpenDocs,
  onOpenLegal,
  onOpenChangelog,
}: LandingPageProps) {
  return (
    <>
      <main>
        <section>
          <div className="mx-auto grid w-full max-w-[1160px] grid-cols-[minmax(0,1fr)] items-center gap-9 px-4 py-10 sm:px-6 sm:py-14 lg:grid-cols-2 lg:gap-14 lg:py-24">
            <div className="hm-hero-enter">
              <h1 className="text-balance text-[clamp(2.125rem,4.2vw,3.5rem)] font-medium leading-[1.06] tracking-[-0.03em] text-hm-ink">
                One Markdown workspace for your coding agents
              </h1>
              <p className="mt-6 max-w-[36rem] text-[16px] leading-[1.6] text-hm-ink-muted sm:text-[18px]">
                Give agents a shared task board and the notes they need. HiveMD
                locks claimed work and records the commit and test results before
                unlocking the next task.
              </p>
              <div className="mt-7 flex flex-wrap items-center gap-3 sm:mt-9">
                <Button variant="primary" size="lg" onClick={onOpenDashboard}>
                  {WORKSPACE_LABEL}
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
        <section id="architecture" className="scroll-mt-6 border-y border-hm-border bg-hm-surface py-20">
          <div className="mx-auto max-w-[1160px] px-6">
            <div className="max-w-[58ch]">
              <h2 className="text-[28px] font-medium leading-[1.2] tracking-[-0.01em] text-hm-ink">
                How HiveMD connects to your tools
              </h2>
              <p className="mt-2.5 text-[15px] leading-[1.6] text-hm-ink-muted">
                Your coding tools connect over MCP. HiveMD keeps task state and
                linked notes available in the dashboard.
              </p>
            </div>

            <ol className="mt-6 divide-y divide-hm-border border-y border-hm-border lg:hidden">
              <li className="py-3 text-sm"><strong>Coding tools</strong><span className="block text-hm-ink-muted">Connect over MCP to request tasks and notes.</span></li>
              <li className="py-3 text-sm"><strong>HiveMD MCP server</strong><span className="block text-hm-ink-muted">Assigns tasks and records work and evidence.</span></li>
              <li className="py-3 text-sm"><strong>Markdown vault and dashboard</strong><span className="block text-hm-ink-muted">Keep notes on disk and track progress on the board.</span></li>
            </ol>
            <div className="mt-10 hidden rounded-[10px] border border-hm-border bg-hm-canvas p-6 lg:block">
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
        <HowItWorksSection />
        <ModesSection onOpenDocs={onOpenDocs} />
        <TrustSection onOpenLegal={onOpenLegal} />
        <FaqSection />
        <FinalCta onOpenDashboard={onOpenDashboard} onOpenDocs={onOpenDocs} />
      </main>
      <LandingFooter
        onOpenDocs={onOpenDocs}
        onOpenLegal={onOpenLegal}
        onOpenChangelog={onOpenChangelog}
      />
    </>
  );
}
