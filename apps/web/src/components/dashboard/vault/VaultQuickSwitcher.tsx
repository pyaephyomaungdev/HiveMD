import { Search } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { NativeDialog } from "@/components/ui/native-dialog";
import type { GraphNodeItem } from "@/data/types";

export interface VaultQuickSwitcherProps {
  open: boolean;
  onClose: () => void;
  query: string;
  onQueryChange: (value: string) => void;
  activeIdx: number;
  setActiveIdx: Dispatch<SetStateAction<number>>;
  results: GraphNodeItem[];
  onOpenNote: (relPath: string) => void;
  /** Called with the trimmed query when Enter is pressed with no match. */
  onCreateFromQuery: (name: string) => void;
}

/** ⌘K dialog: jump to a note by title, slug or path, or create one. */
export function VaultQuickSwitcher({
  open,
  onClose,
  query: quickQuery,
  onQueryChange,
  activeIdx: quickActiveIdx,
  setActiveIdx: setQuickActiveIdx,
  results: quickSwitcherResults,
  onOpenNote,
  onCreateFromQuery,
}: VaultQuickSwitcherProps) {
  return (
    <NativeDialog
      open={open}
      onClose={onClose}
      title="Quick Switcher"
      footer={
        <div className="flex w-full items-center justify-between text-[11.5px] text-hm-ink-muted">
          <span className="font-mono">↑↓ Navigate · Enter Open/Create</span>
          <Button variant="outline" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-hm-ink-muted" />
          <input
            type="text"
            autoFocus
            value={quickQuery}
            onChange={(e) => onQueryChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setQuickActiveIdx((i) =>
                  quickSwitcherResults.length > 0
                    ? (i + 1) % quickSwitcherResults.length
                    : 0
                );
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setQuickActiveIdx((i) =>
                  quickSwitcherResults.length > 0
                    ? (i - 1 + quickSwitcherResults.length) %
                      quickSwitcherResults.length
                    : 0
                );
              } else if (e.key === "Enter") {
                e.preventDefault();
                const chosen =
                  quickSwitcherResults[quickActiveIdx] ??
                  quickSwitcherResults[0];
                if (chosen) {
                  onOpenNote(chosen.relPath);
                } else if (quickQuery.trim()) {
                  onCreateFromQuery(quickQuery.trim());
                }
              }
            }}
            placeholder="Jump to note by title, slug, or path..."
            aria-label="Quick Switcher search"
            className="h-9 w-full rounded-[6px] border border-hm-border bg-hm-canvas pl-9 pr-3 text-[13px] text-hm-ink"
          />
        </div>

        <div className="space-y-1">
          {quickSwitcherResults.length === 0 ? (
            <div className="rounded-[6px] border border-dashed border-hm-border p-4 text-center text-[12.5px] text-hm-ink-muted">
              No matching notes. Press{" "}
              <span className="font-mono font-semibold text-hm-ink">Enter</span>{" "}
              to create{" "}
              <span className="font-mono text-hm-ink">
                {quickQuery.trim() || "new-note"}.md
              </span>
              .
            </div>
          ) : (
            quickSwitcherResults.map((node, idx) => (
              <button
                key={node.id}
                type="button"
                onClick={() => onOpenNote(node.relPath)}
                className={`flex w-full items-center justify-between gap-3 rounded-[6px] px-3 py-2 text-left text-[12.5px] cursor-pointer ${
                  idx === quickActiveIdx
                    ? "bg-hm-accent-tint text-hm-accent"
                    : "hover:bg-hm-subtle text-hm-ink"
                }`}
              >
                <div className="min-w-0">
                  <div className="truncate font-medium">{node.title}</div>
                  <div className="truncate font-mono text-[11px] text-hm-ink-muted">
                    {node.relPath}
                  </div>
                </div>
                <Badge tone="neutral">{node.nodeType}</Badge>
              </button>
            ))
          )}
        </div>
      </div>
    </NativeDialog>
  );
}
