import { ChevronDown, ChevronRight } from "lucide-react";
import { parseWikilinkTarget, type VaultProperty } from "@/lib/vault-markdown";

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
        className="flex w-full items-center justify-between bg-hm-subtle/50 px-3.5 py-2 text-[12px] font-medium text-hm-ink-muted hover:text-hm-ink cursor-pointer"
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
              className="grid min-w-0 gap-1 py-1.5 sm:grid-cols-[minmax(5rem,120px)_minmax(0,1fr)] sm:gap-2"
            >
              <dt className="truncate font-mono text-[12px] text-hm-ink-muted">
                {prop.key}
              </dt>
              <dd className="min-w-0 flex flex-wrap gap-1.5">
                {(Array.isArray(prop.value) ? prop.value : [prop.value]).map((item, index) => {
                  const link = /^\[\[([^[[\]\r\n]+)\]\]$/.exec(item);
                  const key = `${prop.key}-${index}`;
                  if (link?.[1]) {
                    const raw = link[1];
                    return (
                      <button key={key} type="button" onClick={() => openBySlug(raw)}
                        className="max-w-full break-words rounded bg-hm-cobalt-tint px-1.5 py-0.5 font-mono text-[11px] text-hm-cobalt hover:underline cursor-pointer">
                        {parseWikilinkTarget(raw).label}
                      </button>
                    );
                  }
                  return <span key={key} className="break-words font-mono text-[12px] text-hm-ink">{item}</span>;
                })}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
