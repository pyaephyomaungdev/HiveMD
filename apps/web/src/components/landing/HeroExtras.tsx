import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { AgentLogoSvg } from "@/components/ui/agent-logos";
import { AGENTS } from "./landing-shared";

export function HeroExtras({ centered = false }: { centered?: boolean }) {
  const [copied, setCopied] = useState(false);
  const command = "npx -y hivemd@latest init";

  const handleCopy = () => {
    void navigator.clipboard?.writeText(command).catch(() => undefined);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className={`space-y-8 pt-3 ${centered ? "flex flex-col items-center" : ""}`}>
      <div className="inline-flex max-w-full items-center gap-3 rounded-[8px] border border-hm-border bg-hm-surface py-1.5 pl-3.5 pr-1.5 shadow-[0_1px_2px_rgba(23,22,20,0.04)] transition-colors hover:border-hm-border-strong">
        <span className="font-mono text-[12.5px] text-hm-accent">$</span>
        <code className="truncate font-mono text-[12.5px] text-hm-ink">
          {command}
        </code>
        <button
          type="button"
          onClick={handleCopy}
          aria-label="Copy setup command"
          className="inline-flex h-7 items-center gap-1 rounded-[5px] px-2 text-[11.5px] font-medium text-hm-ink-muted transition-colors hover:bg-hm-subtle hover:text-hm-ink active:translate-y-px cursor-pointer"
        >
          {copied ? (
            <Check className="h-3.5 w-3.5 text-hm-accent" />
          ) : (
            <Copy className="h-3.5 w-3.5" />
          )}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>

      <div
        className={`flex flex-wrap items-center gap-x-5 gap-y-2.5 pt-1 ${centered ? "justify-center" : ""
          }`}
      >
        <span className="text-[12px] font-medium text-hm-ink-muted">
          Works with
        </span>
        {AGENTS.map((agent) => (
          <span
            key={agent.id}
            className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-hm-ink"
          >
            <AgentLogoSvg brand={agent.id} className="h-4 w-4 shrink-0" />
            {agent.label}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Asymmetric 2-column hairline specification ledger (replaces 3-col card grid). */
