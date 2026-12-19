import { AgentLogoSvg } from "@/components/ui/agent-logos";
import { AGENTS } from "./landing-shared";

import { CopyButton } from "@/components/ui/copy-button";
import { INSTALL_COMMAND } from "@/data/site";

export function InstallCommand() {
  return (
    <div className="flex w-fit max-w-full flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-hm-border bg-hm-surface px-2.5 py-1">
      <code className="min-w-0 break-words px-1 font-mono text-[12px] text-hm-ink sm:text-[13px]">
        {INSTALL_COMMAND}
      </code>
      <CopyButton text={INSTALL_COMMAND} label="Copy" />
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
