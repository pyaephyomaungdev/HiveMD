import { Copy, FilePenLine, MoreHorizontal, Network, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ContextMenuSurface,
  useContextMenu,
  type ContextMenuEntry,
} from "@/components/ui/context-menu";
import { MarkdownView } from "@/components/ui/markdown-view";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { GraphEdgeItem, GraphNodeItem, TaskItem } from "@/data/types";

export interface GraphViewProps {
  nodes: GraphNodeItem[];
  edges: GraphEdgeItem[];
  tasks: TaskItem[];
  selectedSlug: string | null;
  onSelectSlug: (slug: string) => void;
  fetchNodeMarkdown: (slug: string) => Promise<string | null>;
  onEditInVault?: (relPathOrSlug: string) => void;
}

interface PositionedNode {
  node: GraphNodeItem;
  x: number;
  y: number;
  task?: TaskItem;
}

export function GraphView({
  nodes,
  edges,
  tasks,
  selectedSlug,
  onSelectSlug,
  fetchNodeMarkdown,
  onEditInVault,
}: GraphViewProps) {
  const [zoom, setZoom] = useState(1);
  const [hopDepth, setHopDepth] = useState<1 | 2>(1);
  const [markdown, setMarkdown] = useState<string | null>(null);
  const [loadingMarkdown, setLoadingMarkdown] = useState(false);
  const nodeMenu = useContextMenu<GraphNodeItem>();

  const buildNodeMenu = (node: GraphNodeItem): ContextMenuEntry[] => [
    ...(onEditInVault && node.nodeType !== "phantom"
      ? [
          {
            id: "edit-vault",
            label: "Edit in Vault",
            icon: <FilePenLine className="h-3.5 w-3.5" />,
            onSelect: () => onEditInVault(node.relPath),
          },
        ]
      : []),
    {
      id: "hop-1",
      label: "Focus 1-Hop Subgraph",
      icon: <Network className="h-3.5 w-3.5" />,
      onSelect: () => {
        onSelectSlug(node.slug);
        setHopDepth(1);
      },
    },
    {
      id: "hop-2",
      label: "Expand 2-Hop Subgraph",
      icon: <Network className="h-3.5 w-3.5" />,
      onSelect: () => {
        onSelectSlug(node.slug);
        setHopDepth(2);
      },
    },
    { type: "separator", id: "sep-node" },
    {
      id: "copy-link",
      label: `Copy [[${node.slug}]]`,
      icon: <Copy className="h-3.5 w-3.5" />,
      onSelect: () => {
        if (navigator.clipboard?.writeText) {
          void navigator.clipboard.writeText(`[[${node.slug}]]`);
        }
      },
    },
  ];

  const activeNode = useMemo(
    () =>
      nodes.find((n) => n.slug === selectedSlug) ??
      nodes[0] ??
      null,
    [nodes, selectedSlug]
  );

  const activeNodeSlug = activeNode?.slug ?? null;

  useEffect(() => {
    if (!activeNodeSlug) {
      setMarkdown(null);
      return;
    }
    let cancelled = false;
    setLoadingMarkdown(true);
    void fetchNodeMarkdown(activeNodeSlug).then((md) => {
      if (cancelled) return;
      setMarkdown(md);
      setLoadingMarkdown(false);
    });
    return () => {
      cancelled = true;
    };
  }, [activeNodeSlug, fetchNodeMarkdown]);

  const positioned = useMemo<PositionedNode[]>(() => {
    const taskBySlug = new Map(tasks.map((t) => [t.id.toLowerCase(), t]));
    const clusters = nodes.filter((n) => n.nodeType === "cluster");
    const others = nodes.filter((n) => n.nodeType !== "cluster");

    const cx = 360;
    const cy = 220;
    const result: PositionedNode[] = [];

    clusters.forEach((node, idx) => {
      const angle = (idx / Math.max(clusters.length, 1)) * Math.PI * 2;
      const r = clusters.length === 1 ? 0 : 90;
      result.push({
        node,
        x: cx + Math.cos(angle) * r,
        y: cy + Math.sin(angle) * r,
      });
    });

    others.forEach((node, idx) => {
      const angle = (idx / Math.max(others.length, 1)) * Math.PI * 2 - Math.PI / 2;
      const r = node.nodeType === "knowledge" ? 135 : 185;
      result.push({
        node,
        x: cx + Math.cos(angle) * r,
        y: cy + Math.sin(angle) * r,
        task: taskBySlug.get(node.slug),
      });
    });

    return result;
  }, [nodes, tasks]);

  const posMap = useMemo(
    () => new Map(positioned.map((p) => [p.node.id, p])),
    [positioned]
  );

  const highlightedIds = useMemo(() => {
    const set = new Set<string>();
    if (!activeNode) return set;
    set.add(activeNode.id);

    const frontier = [activeNode.id];
    for (let d = 0; d < hopDepth; d += 1) {
      const nextFrontier: string[] = [];
      for (const cur of frontier) {
        for (const e of edges) {
          if (e.sourceNodeId === cur && !set.has(e.targetNodeId)) {
            set.add(e.targetNodeId);
            nextFrontier.push(e.targetNodeId);
          }
          if (e.targetNodeId === cur && !set.has(e.sourceNodeId)) {
            set.add(e.sourceNodeId);
            nextFrontier.push(e.sourceNodeId);
          }
        }
      }
      frontier.splice(0, frontier.length, ...nextFrontier);
    }
    return set;
  }, [activeNode, edges, hopDepth]);

  return (
    <>
    <div className="grid h-full min-h-0 gap-4 lg:grid-cols-[1.35fr_0.95fr]">
      {/* Interactive SVG Graph Canvas */}
      <div className="flex h-full min-w-0 min-h-0 flex-col overflow-hidden rounded-[10px] border border-hm-border bg-hm-surface">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-hm-border bg-hm-subtle/60 px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2 text-[12.5px] font-medium text-hm-ink">
            <span className="truncate">Wikilink Knowledge Graph</span>
            <span className="shrink-0 font-mono text-[11px] text-hm-ink-muted">
              ({nodes.length} nodes · {edges.length} edges)
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              variant={hopDepth === 1 ? "secondary" : "ghost"}
              size="sm"
              onClick={() => setHopDepth(1)}
            >
              1-hop
            </Button>
            <Button
              variant={hopDepth === 2 ? "secondary" : "ghost"}
              size="sm"
              onClick={() => setHopDepth(2)}
            >
              2-hop
            </Button>
            <Button
              variant="outline"
              size="icon"
              aria-label="Zoom out graph"
              onClick={() => setZoom((z) => Math.max(0.7, Number((z - 0.15).toFixed(2))))}
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant="outline"
              size="icon"
              aria-label="Zoom in graph"
              onClick={() => setZoom((z) => Math.min(1.6, Number((z + 0.15).toFixed(2))))}
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 items-center justify-center bg-hm-canvas p-3">
          <svg
            viewBox="0 0 720 440"
            className="h-full w-full"
            role="img"
            aria-label="Interactive Hivemark wikilink graph"
          >
            <g
              transform={`translate(${360 * (1 - zoom)}, ${220 * (1 - zoom)}) scale(${zoom})`}
            >
              {edges.map((edge) => {
                const src = posMap.get(edge.sourceNodeId);
                const dst = posMap.get(edge.targetNodeId);
                if (!src || !dst) return null;
                const active =
                  highlightedIds.has(edge.sourceNodeId) &&
                  highlightedIds.has(edge.targetNodeId);
                return (
                  <line
                    key={edge.id}
                    x1={src.x}
                    y1={src.y}
                    x2={dst.x}
                    y2={dst.y}
                    stroke={
                      edge.edgeType === "depends_on"
                        ? "#B45309"
                        : edge.edgeType === "cluster"
                          ? "#1D4ED8"
                          : "#CCC7BC"
                    }
                    strokeWidth={active ? 1.75 : 1}
                    strokeDasharray={edge.edgeType === "depends_on" ? "4 3" : undefined}
                    opacity={active ? 0.95 : 0.28}
                  />
                );
              })}

              {positioned.map(({ node, x, y, task }) => {
                const isSelected = activeNode?.id === node.id;
                const inHop = highlightedIds.has(node.id);
                const fill =
                  node.nodeType === "cluster"
                    ? "var(--hm-cobalt)"
                    : task?.status === "done"
                      ? "var(--hm-accent)"
                      : task?.status === "claimed"
                        ? "var(--hm-amber)"
                        : node.nodeType === "phantom"
                          ? "var(--hm-surface)"
                          : "var(--hm-ink)";

                return (
                  <g
                    key={node.id}
                    transform={`translate(${x}, ${y})`}
                    onClick={() => onSelectSlug(node.slug)}
                    onContextMenu={(e) =>
                      nodeMenu.openAtPoint(
                        e as unknown as React.MouseEvent<HTMLElement>,
                        `Node ${node.slug}`,
                        node,
                        buildNodeMenu(node)
                      )
                    }
                    style={{ cursor: "pointer" }}
                    opacity={inHop ? 1 : 0.35}
                  >
                    {isSelected && (
                      <circle
                        r={node.nodeType === "cluster" ? 20 : 15}
                        fill="none"
                        stroke="var(--hm-accent)"
                        strokeWidth="2"
                      />
                    )}
                    <circle
                      r={node.nodeType === "cluster" ? 13 : 9}
                      fill={fill}
                      stroke={node.nodeType === "phantom" ? "var(--hm-ink-muted)" : "var(--hm-surface)"}
                      strokeWidth="2"
                      strokeDasharray={node.nodeType === "phantom" ? "3 2" : undefined}
                    />
                    <text
                      y={node.nodeType === "cluster" ? 26 : 22}
                      textAnchor="middle"
                      fill="var(--hm-ink)"
                      fontSize="11"
                      fontWeight={isSelected ? "700" : "500"}
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {node.slug}
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>
        </div>
      </div>

      {/* Right-Hand Markdown Note Reader */}
      <div className="flex h-full min-w-0 min-h-0 flex-col overflow-hidden rounded-[10px] border border-hm-border bg-hm-surface">
        {activeNode ? (
          <>
            <div className="shrink-0 border-b border-hm-border px-4 py-3">
              <div className="flex items-center justify-between gap-2 min-w-0">
                <span
                  className="min-w-0 flex-1 truncate font-mono text-[12px] font-semibold text-hm-ink"
                  title={activeNode.relPath}
                >
                  {activeNode.relPath}
                </span>
                <div className="flex shrink-0 items-center gap-1.5">
                  <Badge tone={activeNode.nodeType === "cluster" ? "cobalt" : "neutral"}>
                    {activeNode.nodeType}
                  </Badge>
                  <button
                    type="button"
                    aria-label={`Actions for ${activeNode.slug}`}
                    aria-haspopup="menu"
                    onClick={(e) =>
                      nodeMenu.openForElement(
                        e.currentTarget,
                        `Node ${activeNode.slug}`,
                        activeNode,
                        buildNodeMenu(activeNode)
                      )
                    }
                    className="inline-flex h-7 w-7 items-center justify-center rounded-[5px] text-hm-ink-muted hover:bg-hm-subtle hover:text-hm-ink cursor-pointer"
                  >
                    <MoreHorizontal className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              <h2 className="mt-1 break-words text-[15px] font-semibold text-hm-ink">
                {activeNode.title}
              </h2>
            </div>
            <ScrollArea className="min-h-0 flex-1">
              <div className="p-4">
              {loadingMarkdown ? (
                <div className="h-24 animate-pulse rounded-[8px] bg-hm-subtle" />
              ) : markdown ? (
                <MarkdownView
                  markdown={markdown}
                  onSelectWikilink={onSelectSlug}
                />
              ) : (
                <p className="text-[13px] text-hm-ink-muted">
                  {activeNode.nodeType === "phantom"
                    ? "Unresolved [[wikilink]] target — create this Markdown note in the built-in vault to materialize it."
                    : "No Markdown body available."}
                </p>
              )}
              </div>
            </ScrollArea>
          </>
        ) : (
          <div className="p-6 text-[13px] text-hm-ink-muted">
            Select a node to inspect its Markdown note.
          </div>
        )}
      </div>
    </div>
    <ContextMenuSurface state={nodeMenu.state} onClose={nodeMenu.close} />
    </>
  );
}
