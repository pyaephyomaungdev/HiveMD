import { ChevronDown, ChevronRight } from "lucide-react";
import type { VaultProperty } from "@/lib/vault-markdown";

export interface VaultPropertiesCardProps {
  properties: VaultProperty[];
  open: boolean;
  onToggle: () => void;
  onOpenSlug: (slug: string) => void;
}

/** Obsidian-style collapsible card of the note's YAML frontmatter. */
export function VaultPropertiesCard({
  properties,
  open: propertiesOpen,
  onToggle,
  onOpenSlug: openBySlug,
}: VaultPropertiesCardProps) {
  return (
    <div className="rounded-[8px] border border-hm-border bg-hm-surface overflow-hidden">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center justify-between bg-hm-subtle/50 px-3.5 py-2 text-[11.5px] font-semibold uppercase tracking-wide text-hm-ink-muted hover:text-hm-ink cursor-pointer"
      >
        <span>Properties ({properties.length})</span>
        {propertiesOpen ? (
          <ChevronDown className="h-3.5 w-3.5" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5" />
        )}
      </button>
      {propertiesOpen && (
        <dl className="divide-y divide-hm-border/70 px-3.5 py-1 text-[12px]">
          {properties.map((prop) => (
            <div
              key={prop.key}
              className="grid grid-cols-[120px_1fr] items-start gap-2 py-1.5"
            >
              <dt className="truncate font-mono text-[11.5px] text-hm-ink-muted">
                {prop.key}
              </dt>
              <dd className="min-w-0 flex flex-wrap gap-1.5">
                {Array.isArray(prop.value) ? (
                  prop.value.map((item, idx) => {
                    const wikilinkMatch = /^\[\[(.+)\]\]$/.exec(item);
                    if (wikilinkMatch) {
                      const slug = wikilinkMatch[1]!
                        .replace(/\.md$/i, "")
                        .toLowerCase();
                      return (
                        <button
                          key={`${prop.key}-${idx}`}
                          type="button"
                          onClick={() => openBySlug(slug)}
                          className="rounded bg-hm-cobalt-tint px-1.5 py-0.5 font-mono text-[11px] text-hm-cobalt hover:underline cursor-pointer"
                        >
                          [[{slug}]]
                        </button>
                      );
                    }
                    return (
                      <span
                        key={`${prop.key}-${idx}`}
                        className="rounded bg-hm-subtle px-1.5 py-0.5 font-mono text-[11px] text-hm-ink"
                      >
                        {item}
                      </span>
                    );
                  })
                ) : typeof prop.value === "string" &&
                  /^\[\[(.+)\]\]$/.test(prop.value) ? (
                  (() => {
                    const slug = prop.value.slice(2, -2).replace(/\.md$/i, "");
                    return (
                      <button
                        type="button"
                        onClick={() => openBySlug(slug)}
                        className="rounded bg-hm-cobalt-tint px-1.5 py-0.5 font-mono text-[11px] text-hm-cobalt hover:underline cursor-pointer"
                      >
                        {prop.value}
                      </button>
                    );
                  })()
                ) : (
                  <span className="font-mono text-[11.5px] text-hm-ink break-words">
                    {prop.value}
                  </span>
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
