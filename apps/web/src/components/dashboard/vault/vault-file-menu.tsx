import { Copy, FilePenLine, FileText, Network, Trash2 } from "lucide-react";
import type { ContextMenuEntry } from "@/components/ui/context-menu";
import type { VaultTreeEntry } from "@/data/types";

export interface VaultFileMenuHandlers {
  onOpen: (relPath: string) => void;
  onRename: (relPath: string) => void;
  onOpenInGraph: (slug: string) => void;
  onDelete: (relPath: string) => void;
}

/** Context-menu entries for a note in the vault file tree. */
export function buildVaultFileMenu(
  entry: VaultTreeEntry,
  { onOpen, onRename, onOpenInGraph, onDelete }: VaultFileMenuHandlers
): ContextMenuEntry[] {
  const slug = entry.name.replace(/\.md$/i, "").toLowerCase();
  return [
    {
      id: "open-note",
      label: "Open Note",
      icon: <FileText className="h-3.5 w-3.5" />,
      onSelect: () => onOpen(entry.relPath),
    },
    {
      id: "rename-note",
      label: "Rename / Move...",
      icon: <FilePenLine className="h-3.5 w-3.5" />,
      onSelect: () => onRename(entry.relPath),
    },
    {
      id: "open-graph",
      label: "Open in Graph",
      icon: <Network className="h-3.5 w-3.5" />,
      onSelect: () => onOpenInGraph(slug),
    },
    {
      id: "copy-link",
      label: `Copy [[${slug}]]`,
      icon: <Copy className="h-3.5 w-3.5" />,
      onSelect: () => {
        if (navigator.clipboard?.writeText) {
          void navigator.clipboard.writeText(`[[${slug}]]`);
        }
      },
    },
    { type: "separator", id: "sep-vault" },
    {
      id: "delete-note",
      label: "Delete Note",
      icon: <Trash2 className="h-3.5 w-3.5" />,
      tone: "destructive",
      onSelect: () => onDelete(entry.relPath),
    },
  ];
}
