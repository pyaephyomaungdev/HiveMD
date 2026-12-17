import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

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
