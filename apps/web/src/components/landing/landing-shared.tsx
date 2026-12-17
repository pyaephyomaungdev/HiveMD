import type { AgentBrandId } from "@/components/ui/agent-logos";

export type LegalKind = "privacy" | "terms" | "security";

export const AGENTS: Array<{ id: AgentBrandId; label: string }> = [
  { id: "antigravity", label: "Antigravity" },
  { id: "claude-code", label: "Claude Code" },
  { id: "cursor", label: "Cursor" },
  { id: "zcode", label: "ZCode" },
  { id: "codex", label: "Codex" },
  { id: "gemini-cli", label: "Gemini CLI" },
  { id: "opencode", label: "OpenCode" },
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
      <h2 className="text-balance text-[28px] font-bold leading-[1.14] tracking-[-0.025em] text-hm-ink">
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

/** Install command pill + "Works with" logo row shown under the hero CTA. */
