import { Check, Copy, Terminal } from "lucide-react";
import { useState } from "react";
import { SectionHeading } from "./landing-shared";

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
