import type { GraphEdgeItem, GraphNodeItem } from "@/data/types";

export interface VaultLocalGraphProps {
  activeNode: GraphNodeItem | null;
  nodes: GraphNodeItem[];
  edges: GraphEdgeItem[];
  onSelectNode: (slug: string) => void;
}

export function VaultLocalGraph({
  activeNode,
  nodes,
  edges,
  onSelectNode,
}: VaultLocalGraphProps) {
  if (!activeNode) {
    return (
      <p className="text-[12px] text-hm-ink-muted">
        Select a Markdown note to inspect its local graph.
      </p>
    );
  }

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const neighborMap = new Map<
    string,
    { node: GraphNodeItem; kind: "out" | "in" }
  >();

  for (const edge of edges) {
    if (edge.sourceNodeId === activeNode.id) {
      const target = nodeMap.get(edge.targetNodeId);
      if (target && target.id !== activeNode.id && !neighborMap.has(target.id)) {
        neighborMap.set(target.id, { node: target, kind: "out" });
      }
    } else if (edge.targetNodeId === activeNode.id) {
      const source = nodeMap.get(edge.sourceNodeId);
      if (source && source.id !== activeNode.id && !neighborMap.has(source.id)) {
        neighborMap.set(source.id, { node: source, kind: "in" });
      }
    }
  }

  const neighbors = Array.from(neighborMap.values());
  const cx = 120;
  const cy = 110;
  const radius = neighbors.length > 6 ? 82 : 72;

  return (
    <div className="space-y-2">
      <div className="rounded-[8px] border border-hm-border bg-hm-canvas p-2">
        <svg
          viewBox="0 0 240 220"
          className="h-[200px] w-full"
          role="img"
          aria-label={`Local graph for ${activeNode.slug}`}
        >
          {neighbors.map(({ node, kind }, idx) => {
            const angle =
              (idx / Math.max(neighbors.length, 1)) * Math.PI * 2 - Math.PI / 2;
            const nx = cx + Math.cos(angle) * radius;
            const ny = cy + Math.sin(angle) * radius;
            return (
              <line
                key={`edge-${node.id}`}
                x1={cx}
                y1={cy}
                x2={nx}
                y2={ny}
                stroke={
                  kind === "out"
                    ? "var(--hm-cobalt)"
                    : "var(--hm-border-strong)"
                }
                strokeWidth="1.4"
                strokeDasharray={node.nodeType === "phantom" ? "3 2" : undefined}
              />
            );
          })}

          {/* Center Active Node */}
          <g transform={`translate(${cx}, ${cy})`}>
            <circle
              r="14"
              fill="var(--hm-accent-tint)"
              stroke="var(--hm-accent)"
              strokeWidth="1.75"
            />
            <circle r="7" fill="var(--hm-accent)" />
            <text
              y="24"
              textAnchor="middle"
              fill="var(--hm-ink)"
              fontSize="9.5"
              fontWeight="700"
              fontFamily="JetBrains Mono, monospace"
            >
              {activeNode.slug.slice(0, 18)}
            </text>
          </g>

          {/* Neighbor Nodes */}
          {neighbors.map(({ node }, idx) => {
            const angle =
              (idx / Math.max(neighbors.length, 1)) * Math.PI * 2 - Math.PI / 2;
            const nx = cx + Math.cos(angle) * radius;
            const ny = cy + Math.sin(angle) * radius;
            const isPhantom = node.nodeType === "phantom";
            return (
              <g
                key={node.id}
                transform={`translate(${nx}, ${ny})`}
                onClick={() => {
                  if (!isPhantom) onSelectNode(node.slug);
                }}
                style={{ cursor: isPhantom ? "default" : "pointer" }}
              >
                <circle
                  r="7"
                  fill={
                    isPhantom
                      ? "var(--hm-surface)"
                      : node.nodeType === "cluster"
                        ? "var(--hm-cobalt)"
                        : "var(--hm-ink)"
                  }
                  stroke={
                    isPhantom ? "var(--hm-ink-muted)" : "var(--hm-surface)"
                  }
                  strokeWidth="1.5"
                  strokeDasharray={isPhantom ? "2 2" : undefined}
                />
                <text
                  y="16"
                  textAnchor="middle"
                  fill="var(--hm-ink-muted)"
                  fontSize="8.5"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {node.slug.slice(0, 14)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <p className="text-[11px] text-hm-ink-muted">
        {neighbors.length === 0
          ? "No connected [[wikilinks]] yet."
          : `${neighbors.length} connected note${neighbors.length === 1 ? "" : "s"} — click any node to open.`}
      </p>
    </div>
  );
}
