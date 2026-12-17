import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { AgentLogoSvg } from "@/components/ui/agent-logos";
import { AGENTS } from "./landing-shared";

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
