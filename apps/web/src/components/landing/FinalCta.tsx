import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";

export function FinalCta({
  onOpenDashboard,
  onOpenDocs,
}: {
  onOpenDashboard: () => void;
  onOpenDocs?: () => void;
}) {
  return (
    <section className="border-t border-hm-border bg-hm-surface">
      <div className="mx-auto flex max-w-[1160px] flex-col items-start justify-between gap-6 px-6 py-16 md:flex-row md:items-center">
        <div className="max-w-[52ch]">
          <h2 className="text-balance text-[28px] font-bold leading-[1.15] tracking-[-0.025em] text-hm-ink">
            Give your coding agents a shared memory.
          </h2>
          <p className="mt-2.5 text-[15px] leading-[1.6] text-hm-ink-muted">
            Open the live dashboard, or read the docs and connect your IDEs in
            about a minute.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" size="md" onClick={onOpenDashboard}>
            Open Dashboard
            <ArrowRight className="h-4 w-4" />
          </Button>
          {onOpenDocs && (
            <Button variant="secondary" size="md" onClick={onOpenDocs}>
              Read the Docs
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}
