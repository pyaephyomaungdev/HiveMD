import { Link2, ListTree, Network, X } from "lucide-react";
import { VaultLocalGraph } from "@/components/dashboard/VaultLocalGraph";
import type { RefObject } from "react";
import { dashboardPath } from "@/lib/dashboard-route";
import { CopyButton } from "@/components/ui/copy-button";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { GraphEdgeItem, GraphNodeItem } from "@/data/types";
import type { VaultHeading } from "@/lib/vault-markdown";
import type { RightPaneTab } from "./vault-shared";

export interface VaultInspectorProps {
  width: number;
  drawerClose?: RefObject<HTMLButtonElement | null>;
  onClose?: () => void;
  tab: RightPaneTab;
  onTabChange: (tab: RightPaneTab) => void;
  activeNode: GraphNodeItem | null;
  nodes: GraphNodeItem[];
  edges: GraphEdgeItem[];
  outgoingNodes: GraphNodeItem[];
  backlinkNodes: GraphNodeItem[];
  headings: VaultHeading[];
  onJumpToHeading: (headingId: string, line: number) => void;
  onOpenSlug: (slug: string) => void;
  onOpenInGraph: (slug: string) => void;
}

/** Right pane: outgoing links and backlinks, document outline, local graph. */
export function VaultInspector({
  width,
  drawerClose,
  onClose,
  tab: rightPaneTab,
  onTabChange,
  activeNode,
  nodes,
  edges,
  outgoingNodes,
  backlinkNodes,
  headings,
  onJumpToHeading,
  onOpenSlug: openBySlug,
  onOpenInGraph,
}: VaultInspectorProps) {
  return (
    <aside
      id="vault-inspector"
      aria-label="Note links and backlinks"
      style={onClose ? undefined : { width: `${width}px` }}
      className={onClose
        ? "absolute inset-y-0 right-0 z-20 flex w-[min(20rem,100%)] flex-col overflow-hidden border-l border-hm-border bg-hm-surface"
        : "hidden h-full shrink-0 flex-col overflow-hidden bg-hm-surface xl:flex"}
    >
      {onClose && (
        <div className="flex shrink-0 items-center justify-between border-b border-hm-border px-3 py-2">
          <h2 className="text-sm font-semibold">Note inspector</h2>
          <Button ref={drawerClose} size="icon" variant="ghost" aria-label="Close inspector pane" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>
      )}
      <div className="flex shrink-0 items-center justify-between border-b border-hm-border px-2.5 py-2">
        <div className="inline-flex rounded-[6px] border border-hm-border bg-hm-subtle p-0.5">
          {(
            [
              { id: "links", label: "Links", icon: Link2 },
              { id: "outline", label: "Outline", icon: ListTree },
              { id: "local", label: "Local", icon: Network },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = rightPaneTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onTabChange(tab.id)}
                className={`inline-flex items-center gap-1 rounded-[6px] px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                  active
                    ? "bg-hm-surface text-hm-ink"
                    : "text-hm-ink-muted hover:text-hm-ink"
                }`}
              >
                <Icon className="h-3 w-3" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
        {activeNode && (
          <button
            type="button"
            onClick={() => onOpenInGraph(activeNode.slug)}
            aria-label="Open full graph"
            title="Open full graph"
            className="inline-flex h-6 w-6 items-center justify-center rounded-[6px] text-hm-ink-muted hover:bg-hm-subtle hover:text-hm-ink cursor-pointer"
          >
            <Network className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <ScrollArea className="flex-1 min-h-0">
        <div className="space-y-5 p-3.5">
          {rightPaneTab === "links" && (
            <>
              <div>
                <h3 className="text-[12px] font-medium text-hm-ink-muted">
                  Outgoing ({outgoingNodes.length})
                </h3>
                {outgoingNodes.length === 0 ? (
                  <p className="mt-1.5 text-[12px] text-hm-ink-muted">
                    No outgoing [[wikilinks]].
                  </p>
                ) : (
                  <div className="mt-1.5 space-y-1">
                    {outgoingNodes.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        disabled={n.nodeType === "phantom"}
                        onClick={() => openBySlug(n.slug)}
                        className="flex w-full min-w-0 items-center justify-between gap-2 rounded-[6px] border border-hm-border bg-hm-canvas px-2.5 py-1.5 text-left text-[12px] hover:border-hm-border-strong disabled:opacity-60 cursor-pointer"
                      >
                        <span className="truncate font-mono text-hm-cobalt-ink">
                          [[{n.slug}]]
                        </span>
                        <span className="shrink-0 text-[11px] text-hm-ink-muted">
                          {n.nodeType}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h3 className="text-[12px] font-medium text-hm-ink-muted">
                  Backlinks ({backlinkNodes.length})
                </h3>
                {backlinkNodes.length === 0 ? (
                  <p className="mt-1.5 text-[12px] text-hm-ink-muted">
                    No incoming backlinks yet.
                  </p>
                ) : (
                  <div className="mt-1.5 space-y-1">
                    {backlinkNodes.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => openBySlug(n.slug)}
                        className="flex w-full min-w-0 items-center justify-between gap-2 rounded-[6px] border border-hm-border bg-hm-canvas px-2.5 py-1.5 text-left text-[12px] hover:border-hm-border-strong cursor-pointer"
                      >
                        <span className="truncate font-mono text-hm-ink">
                          [[{n.slug}]]
                        </span>
                        <span className="shrink-0 text-[11px] text-hm-ink-muted">
                          {n.nodeType}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {rightPaneTab === "outline" && (
            <div>
              <h3 className="text-[12px] font-medium text-hm-ink-muted">
                Document Outline ({headings.length})
              </h3>
              {headings.length === 0 ? (
                <p className="mt-1.5 text-[12px] text-hm-ink-muted">
                  Add `#`, `##`, or `###` headings to build a live outline.
                </p>
              ) : (
                <div className="mt-2 space-y-1">
                  {headings.map((h) => (
                    <div key={h.id} className="flex min-w-0 items-center">
                    <button
                      type="button"
                      onClick={() => onJumpToHeading(h.id, h.line)}
                      style={{ paddingLeft: `${8 + (h.level - 1) * 10}px` }}
                      className="flex w-full min-w-0 items-center justify-between gap-2 rounded-[6px] py-1 pr-2 text-left text-[12px] text-hm-ink-muted hover:bg-hm-subtle hover:text-hm-ink cursor-pointer"
                    >
                      <span className="truncate">{h.text}</span>
                      <span className="shrink-0 font-mono text-[11px]">
                        L{h.line}
                      </span>
                    </button>
                    {activeNode && <CopyButton text={window.location.origin + dashboardPath({ tab: "vault", note: activeNode.relPath, heading: h.text })} label="" accessibleLabel={`Copy link to ${h.text}`} />}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {rightPaneTab === "local" && (
            <VaultLocalGraph
              activeNode={activeNode}
              nodes={nodes}
              edges={edges}
              onSelectNode={openBySlug}
            />
          )}
        </div>
      </ScrollArea>
    </aside>
  );
}
