import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { ModelItem, TaskComplexity } from "@/data/types";

export interface ModelsViewProps {
  models: ModelItem[];
  onSyncModels: () => Promise<void>;
}

const TIER_META: Record<
  TaskComplexity,
  { label: string; rule: string; tone: "accent" | "amber" | "crimson" }
> = {
  low: { label: "Tier 1 · Low", rule: "Input < $1.00 / 1M tokens", tone: "accent" },
  medium: {
    label: "Tier 2 · Medium",
    rule: "Input $1.00 – $5.00 / 1M tokens",
    tone: "amber",
  },
  high: { label: "Tier 3 · High", rule: "Input > $5.00 / 1M tokens", tone: "crimson" },
};

export function ModelsView({ models, onSyncModels }: ModelsViewProps) {
  const [provider, setProvider] = useState<string>("all");
  const [syncing, setSyncing] = useState(false);

  const providers = ["all", "google", "anthropic", "xai", "zai", "openai"];
  const filtered =
    provider === "all"
      ? models
      : models.filter((m) => m.provider === provider);

  const handleSync = async () => {
    setSyncing(true);
    try {
      await onSyncModels();
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 overflow-hidden">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {providers.map((p) => (
            <Button
              key={p}
              variant={provider === p ? "secondary" : "ghost"}
              size="sm"
              onClick={() => setProvider(p)}
            >
              {p === "all" ? "All Providers" : p}
            </Button>
          ))}
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void handleSync()}
          disabled={syncing}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
          {syncing ? "Syncing..." : "Sync Catalog"}
        </Button>
      </div>

      <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-3">
      {(["low", "medium", "high"] as TaskComplexity[]).map((tier) => {
        const meta = TIER_META[tier];
        const tierModels = filtered.filter((m) => m.tier === tier);
        return (
          <section
            key={tier}
            className="flex h-full min-h-0 flex-col overflow-hidden rounded-[10px] border border-hm-border bg-hm-surface"
          >
            <header className="flex shrink-0 items-center justify-between gap-2 border-b border-hm-border bg-hm-subtle/60 px-4 py-2.5">
              <div className="flex min-w-0 flex-col gap-0.5">
                <div className="flex items-center gap-2">
                  <Badge tone={meta.tone}>{meta.label}</Badge>
                  <span className="font-mono text-[11px] text-hm-ink-muted tabular-nums">
                    {tierModels.length}
                  </span>
                </div>
                <span className="truncate text-[11.5px] text-hm-ink-muted">{meta.rule}</span>
              </div>
            </header>

            <ScrollArea orientation="both" className="min-h-0 flex-1">
              <table className="w-full border-collapse text-left text-[12px]">
                <thead className="sticky top-0 z-10">
                  <tr className="border-b border-hm-border bg-hm-canvas text-[11px] font-semibold text-hm-ink-muted uppercase">
                    <th className="px-3 py-2">Model ID</th>
                    <th className="px-2.5 py-2 text-right">In/1M</th>
                    <th className="px-2.5 py-2 text-right">Out/1M</th>
                    <th className="px-3 py-2 text-right">Ctx</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hm-border">
                  {tierModels.length === 0 ? (
                    <tr>
                      <td
                        colSpan={4}
                        className="px-4 py-6 text-center text-hm-ink-muted"
                      >
                        No models in this tier for &ldquo;{provider}&rdquo;.
                      </td>
                    </tr>
                  ) : (
                    tierModels.map((m) => (
                      <tr key={m.modelId} className="hover:bg-hm-canvas/70">
                        <td className="px-3 py-2">
                          <div className="font-mono text-[11.5px] font-medium text-hm-ink break-all">
                            {m.modelId}
                          </div>
                          <div className="text-[10.5px] capitalize text-hm-ink-muted">
                            {m.provider}
                          </div>
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono tabular-nums text-hm-ink">
                          ${m.inputPricePerM.toFixed(2)}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono tabular-nums text-hm-ink-muted">
                          ${m.outputPricePerM.toFixed(2)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-hm-ink-muted">
                          {Math.round(m.contextWindow / 1000)}k
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </ScrollArea>
          </section>
        );
      })}
      </div>
    </div>
  );
}
