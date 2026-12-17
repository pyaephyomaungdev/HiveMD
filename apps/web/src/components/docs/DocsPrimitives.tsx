import { Check, Copy } from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";

export function CodeSnippet({
  label,
  code,
  copiedKey,
  onCopy,
}: {
  label: string;
  code: string;
  copiedKey: string | null;
  onCopy: (key: string, text: string) => void;
}) {
  const isCopied = copiedKey === label;
  return (
    <div className="overflow-hidden rounded-[8px] border border-hm-border bg-hm-canvas">
      <div className="flex items-center justify-between border-b border-hm-border bg-hm-subtle/70 px-3 py-1.5">
        <span className="font-mono text-[11px] font-medium text-hm-ink-muted">
          {label}
        </span>
        <button
          type="button"
          onClick={() => onCopy(label, code)}
          className="inline-flex items-center gap-1 rounded-[5px] px-2 py-0.5 text-[11px] font-medium text-hm-ink-muted hover:bg-hm-surface hover:text-hm-ink cursor-pointer"
        >
          {isCopied ? (
            <Check className="h-3 w-3 text-hm-accent" />
          ) : (
            <Copy className="h-3 w-3" />
          )}
          {isCopied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="p-3.5 font-mono text-[12px] leading-relaxed text-hm-ink whitespace-pre-wrap break-all">
        {code}
      </pre>
    </div>
  );
}

export function SectionCard({
  id,
  title,
  badge,
  children,
}: {
  id: string;
  title: string;
  badge?: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      className="scroll-mt-6 rounded-[12px] border border-hm-border bg-hm-surface p-6 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hm-border pb-3">
        <h2 className="text-[18px] font-semibold tracking-tight text-hm-ink">
          {title}
        </h2>
        {badge && (
          <Badge tone="accent" className="font-mono text-[11px]">
            {badge}
          </Badge>
        )}
      </div>
      <div className="space-y-4 text-[13.5px] leading-relaxed text-hm-ink-muted">
        {children}
      </div>
    </section>
  );
}
