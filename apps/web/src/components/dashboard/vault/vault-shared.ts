import type { DropdownOption } from "@/components/ui/dropdown-menu";
import type {
  GraphEdgeItem,
  GraphNodeItem,
  VaultTreeEntry,
} from "@/data/types";

export type EditorMode = "edit" | "split" | "preview";
export type LeftPaneTab = "files" | "search";
export type RightPaneTab = "outline" | "links" | "local";

export interface FocusLineRequest {
  line: number;
  seq: number;
}

export interface WikiSuggestState {
  startIdx: number;
  query: string;
  activeIdx: number;
}

export const NOTE_FOLDER_OPTIONS = [
  { value: "knowledge", label: "knowledge/" },
  { value: "clusters", label: "clusters/" },
  { value: "tasks", label: "tasks/" },
  { value: "logs", label: "logs/" },
] as const;

export const DEFAULT_LEFT_WIDTH = 244;
export const DEFAULT_RIGHT_WIDTH = 264;
export const DEFAULT_SPLIT_RATIO = 50;

/** True when a note has a loaded draft that differs from its saved content. */
export function isPathDirty(
  drafts: Record<string, string>,
  savedContents: Record<string, string>,
  relPath: string
): boolean {
  return relPath in drafts && drafts[relPath] !== savedContents[relPath];
}

/** Outgoing links and backlinks of the active note, de-duplicated. */
export function findNoteLinks(
  activeNode: GraphNodeItem | null,
  nodes: GraphNodeItem[],
  edges: GraphEdgeItem[]
): { outgoingNodes: GraphNodeItem[]; backlinkNodes: GraphNodeItem[] } {
  if (!activeNode) return { outgoingNodes: [], backlinkNodes: [] };
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const out: GraphNodeItem[] = [];
  const back: GraphNodeItem[] = [];
  const seenOut = new Set<string>();
  const seenBack = new Set<string>();

  for (const e of edges) {
    if (e.sourceNodeId === activeNode.id && !seenOut.has(e.targetNodeId)) {
      const target = nodeMap.get(e.targetNodeId);
      if (target) {
        seenOut.add(target.id);
        out.push(target);
      }
    }
    if (e.targetNodeId === activeNode.id && !seenBack.has(e.sourceNodeId)) {
      const source = nodeMap.get(e.sourceNodeId);
      if (source) {
        seenBack.add(source.id);
        back.push(source);
      }
    }
  }
  return { outgoingNodes: out, backlinkNodes: back };
}

/** Every folder in the vault tree plus the default note folders, as options. */
export function collectFolderOptions(tree: VaultTreeEntry[]): DropdownOption[] {
  const folders = new Set<string>(NOTE_FOLDER_OPTIONS.map((o) => o.value));
  const collect = (entries: VaultTreeEntry[]) => {
    for (const entry of entries) {
      if (entry.kind === "folder") {
        folders.add(entry.relPath);
        if (entry.children) collect(entry.children);
      }
    }
  };
  collect(tree);
  return Array.from(folders)
    .sort()
    .map((f) => ({ value: f, label: `${f}/`, mono: true }));
}

export function filterNotesByQuery(
  realNodes: GraphNodeItem[],
  query: string
): GraphNodeItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return realNodes;
  return realNodes.filter(
    (n) =>
      n.title.toLowerCase().includes(q) ||
      n.slug.toLowerCase().includes(q) ||
      n.relPath.toLowerCase().includes(q)
  );
}

/** Append ".md" unless the name already ends with it. */
export function withMarkdownExtension(rawName: string): string {
  return rawName.toLowerCase().endsWith(".md") ? rawName : `${rawName}.md`;
}
