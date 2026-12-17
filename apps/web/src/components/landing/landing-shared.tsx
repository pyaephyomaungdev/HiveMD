import type { AgentBrandId } from "@/components/ui/agent-logos";

export type LegalKind = "privacy" | "terms" | "security";

export const AGENTS: Array<{ id: AgentBrandId; label: string }> = [
  { id: "antigravity", label: "Antigravity" },
  { id: "claude-code", label: "Claude Code" },
  { id: "codex", label: "Codex" },
  { id: "cursor", label: "Cursor" },
  { id: "gemini-cli", label: "Gemini CLI" },
  { id: "opencode", label: "OpenCode" },
  { id: "zcode", label: "ZCode" },
];

export function SectionHeading({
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
