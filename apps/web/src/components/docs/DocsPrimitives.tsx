import type { ReactNode } from "react";
import { CopyButton } from "@/components/ui/copy-button";
import { ScrollArea } from "@/components/ui/scroll-area";

export function CodeSnippet({ label, code }: { label: string; code: string }) {
  return (
    <div className="min-w-0 overflow-hidden rounded-lg border border-hm-border bg-hm-canvas">
      <div className="flex min-w-0 items-center justify-between gap-2 border-b border-hm-border bg-hm-subtle px-3 py-1.5">
        <span className="min-w-0 text-[13px] font-medium text-hm-ink-muted">{label}</span>
        <CopyButton text={code} accessibleLabel={`Copy ${label}`} />
      </div>
      <ScrollArea
        type="auto"
        orientation="horizontal"
        viewportProps={{ role: "region", "aria-label": label, tabIndex: 0 }}
      >
        <pre className="p-3.5 font-mono text-[13px] leading-relaxed text-hm-ink">{code}</pre>
      </ScrollArea>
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
      className="min-w-0 scroll-mt-6 space-y-4 border-t border-hm-border py-5 sm:rounded-xl sm:border sm:bg-hm-surface sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hm-border pb-3">
        <h2 className="text-[18px] font-medium text-hm-ink">
          {title}
        </h2>
        {badge && (
          <span className="font-mono text-[12px] text-hm-ink-muted">{badge}</span>
        )}
      </div>
      <div className="space-y-4 text-[14px] leading-relaxed text-hm-ink-muted">
        {children}
      </div>
    </section>
  );
}
