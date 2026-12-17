import { useState } from "react";
import { SectionHeading } from "./landing-shared";

export function FeaturesSection() {
  const [activeLink, setActiveLink] = useState<"cluster" | "depends" | "evidence">(
    "cluster"
  );

  const specs = [
    {
      name: "Obsidian-grade Markdown vault",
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
        "Detects Antigravity, Claude Code, Cursor, and ZCode on your machine and registers HiveMD without touching your other MCP servers.",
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
            title="One Markdown source of truth for notes, tasks, and verification."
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
                  className={`rounded-[5px] px-2.5 py-1 font-mono text-[11px] transition-colors cursor-pointer ${activeLink === key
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
              <dt className="text-[15px] font-semibold tracking-tight text-hm-ink">
                {spec.name}
              </dt>
              <dd className="font-mono text-[11.5px] text-hm-accent sm:text-right">
                {spec.mechanism}
              </dd>
              <dd className="text-[13.5px] leading-[1.6] text-hm-ink-muted sm:col-span-2">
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
