import {
  ChevronDown,
  ChevronRight,
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  MoreHorizontal,
  Search,
  X,
} from "lucide-react";
import type {
  Dispatch,
  DragEvent,
  MouseEvent as ReactMouseEvent,
  SetStateAction,
} from "react";
import { Button } from "@/components/ui/button";
import type { RefObject } from "react";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { VaultSearchResult, VaultTreeEntry } from "@/data/types";
import { isPathDirty, type LeftPaneTab } from "./vault-shared";

export interface VaultFilePaneProps {
  tree: VaultTreeEntry[];
  width: number;
  drawerClose?: RefObject<HTMLButtonElement | null>;
  onClose?: () => void;
  tab: LeftPaneTab;
  onTabChange: (tab: LeftPaneTab) => void;
  treeFilter: string;
  onTreeFilterChange: (value: string) => void;
  contentQuery: string;
  onContentQueryChange: (value: string) => void;
  searching: boolean;
  searchResults: VaultSearchResult[];
  expandedFolders: Record<string, boolean>;
  setExpandedFolders: Dispatch<SetStateAction<Record<string, boolean>>>;
  dragOverFolder: string | null;
  setDragOverFolder: Dispatch<SetStateAction<string | null>>;
  onDropOnFolder: (
    e: DragEvent<HTMLButtonElement>,
    folderRelPath: string
  ) => void;
  activePath: string | null;
  drafts: Record<string, string>;
  savedContents: Record<string, string>;
  onSelectPath: (relPath: string) => void;
  onOpenSearchMatch: (relPath: string, line: number) => void;
  onNewNote: () => void;
  onNewFolder: () => void;
  onFileContextMenu: (
    e: ReactMouseEvent<HTMLElement>,
    entry: VaultTreeEntry
  ) => void;
  onFileActionsMenu: (anchor: HTMLElement, entry: VaultTreeEntry) => void;
}

/** Left pane: file tree with filename filter, plus full-text search results. */
export function VaultFilePane({
  tree,
  width,
  drawerClose,
  onClose,
  tab: leftPaneTab,
  onTabChange,
  treeFilter,
  onTreeFilterChange,
  contentQuery,
  onContentQueryChange,
  searching,
  searchResults,
  expandedFolders,
  setExpandedFolders,
  dragOverFolder,
  setDragOverFolder,
  onDropOnFolder,
  activePath,
  drafts,
  savedContents,
  onSelectPath,
  onOpenSearchMatch,
  onNewNote,
  onNewFolder,
  onFileContextMenu,
  onFileActionsMenu,
}: VaultFilePaneProps) {
  const renderTreeEntries = (entries: VaultTreeEntry[], depth = 0) => {
    const q = treeFilter.trim().toLowerCase();

    return entries.map((entry) => {
      if (entry.kind === "folder") {
        const isOpen = q ? true : (expandedFolders[entry.relPath] ?? true);
        const isDragOver = dragOverFolder === entry.relPath;
        return (
          <div key={entry.relPath} className="min-w-0">
            <button
              type="button"
              onClick={() =>
                setExpandedFolders((prev) => ({
                  ...prev,
                  [entry.relPath]: !isOpen,
                }))
              }
              onDragOver={(e) => {
                e.preventDefault();
                if (dragOverFolder !== entry.relPath) {
                  setDragOverFolder(entry.relPath);
                }
              }}
              onDragLeave={() => {
                if (dragOverFolder === entry.relPath) {
                  setDragOverFolder(null);
                }
              }}
              onDrop={(e) => onDropOnFolder(e, entry.relPath)}
              style={{ paddingLeft: `${8 + depth * 12}px` }}
              className={`flex w-full min-w-0 items-center gap-1.5 rounded-[6px] py-1.5 pr-2 text-left text-[13px] font-medium text-hm-ink transition-colors cursor-pointer ${
                isDragOver
                  ? "bg-hm-cobalt-tint ring-1 ring-inset ring-hm-cobalt"
                  : "hover:bg-hm-subtle"
              }`}
            >
              {isOpen ? (
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-hm-ink-muted" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-hm-ink-muted" />
              )}
              {isOpen ? (
                <FolderOpen className="h-3.5 w-3.5 shrink-0 text-hm-cobalt" />
              ) : (
                <Folder className="h-3.5 w-3.5 shrink-0 text-hm-ink-muted" />
              )}
              <span className="truncate">{entry.name}</span>
            </button>
            {isOpen && entry.children && (
              <div className="space-y-0.5">
                {renderTreeEntries(entry.children, depth + 1)}
              </div>
            )}
          </div>
        );
      }

      if (q && !entry.relPath.toLowerCase().includes(q)) {
        return null;
      }

      const isActive = activePath === entry.relPath;
      const tabDirty = isPathDirty(drafts, savedContents, entry.relPath);
      return (
        <div
          key={entry.relPath}
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData("text/plain", entry.relPath);
            e.dataTransfer.effectAllowed = "move";
          }}
          onContextMenu={(e) => onFileContextMenu(e, entry)}
          style={{ paddingLeft: `${22 + depth * 12}px` }}
          className={`group flex min-w-0 items-center justify-between gap-1 rounded-[6px] py-1 pr-1 text-[13px] transition-colors ${
            isActive
              ? "bg-hm-accent-tint text-hm-accent font-medium"
              : "text-hm-ink-muted hover:bg-hm-subtle hover:text-hm-ink"
          }`}
        >
          <button
            type="button"
            onClick={() => onSelectPath(entry.relPath)}
            className="flex min-w-0 flex-1 items-center gap-1.5 py-0.5 text-left cursor-pointer"
            title={entry.relPath}
          >
            <FileText className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate font-mono text-[12px]">{entry.name}</span>
            {tabDirty && (
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full bg-hm-amber"
                title="Unsaved changes"
              />
            )}
          </button>
          <button
            type="button"
            aria-label={`Actions for ${entry.name}`}
            aria-haspopup="menu"
            onClick={(e) => {
              e.stopPropagation();
              onFileActionsMenu(e.currentTarget, entry);
            }}
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] text-hm-ink-muted hover:bg-hm-surface hover:text-hm-ink cursor-pointer"
          >
            <MoreHorizontal className="h-3.5 w-3.5" />
          </button>
        </div>
      );
    });
  };

  return (
    <section
      id="vault-files"
      aria-label="Vault files"
      style={onClose ? undefined : { width: `${width}px` }}
      className={onClose
        ? "absolute inset-y-0 left-0 z-20 flex w-[min(20rem,100%)] flex-col overflow-hidden border-r border-hm-border bg-hm-surface"
        : "flex h-full shrink-0 flex-col overflow-hidden bg-hm-surface"}
    >
      {onClose && (
        <div className="flex shrink-0 items-center justify-between border-b border-hm-border px-3 py-2">
          <h2 className="text-sm font-semibold">Vault files</h2>
          <Button ref={drawerClose} size="icon" variant="ghost" aria-label="Close file explorer" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>
      )}
      <div className="shrink-0 space-y-2 border-b border-hm-border p-3">
        <div className="flex items-center justify-between gap-1.5">
          <div className="inline-flex rounded-[6px] border border-hm-border bg-hm-subtle p-0.5">
            {(
              [
                { id: "files", label: "Files" },
                { id: "search", label: "Search" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => onTabChange(tab.id)}
                className={`rounded-[6px] px-2 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                  leftPaneTab === tab.id
                    ? "bg-hm-surface text-hm-ink"
                    : "text-hm-ink-muted hover:text-hm-ink"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1">
            <Button variant="outline" size="sm" onClick={onNewNote}>
              <FilePlus2 className="h-3.5 w-3.5" />
              Note
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="New folder"
              title="New folder"
              onClick={onNewFolder}
            >
              <FolderPlus className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>

        {leftPaneTab === "files" ? (
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-hm-ink-muted" />
            <input
              type="search"
              value={treeFilter}
              onChange={(e) => onTreeFilterChange(e.target.value)}
              placeholder="Filter filenames..."
              aria-label="Search vault files"
              className="h-7 w-full rounded-[6px] border border-hm-border bg-hm-canvas pl-8 pr-2 text-[12px] text-hm-ink"
            />
          </div>
        ) : (
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-hm-ink-muted" />
            <input
              type="search"
              value={contentQuery}
              onChange={(e) => onContentQueryChange(e.target.value)}
              placeholder="Search inside all notes..."
              aria-label="Search vault content"
              className="h-7 w-full rounded-[6px] border border-hm-border bg-hm-canvas pl-8 pr-2 text-[12px] text-hm-ink"
            />
          </div>
        )}
      </div>

      <ScrollArea className="flex-1 min-h-0">
        <div className="p-2 space-y-0.5">
          {leftPaneTab === "files" ? (
            tree.length === 0 ? (
              <p className="px-2 py-4 text-[12px] text-hm-ink-muted">
                No Markdown notes yet. Create one with + Note.
              </p>
            ) : (
              renderTreeEntries(tree)
            )
          ) : !contentQuery.trim() ? (
            <p className="px-2 py-4 text-[12px] text-hm-ink-muted">
              Type a keyword to search across every Markdown note in the vault.
            </p>
          ) : searching ? (
            <p className="px-2 py-4 text-[12px] text-hm-ink-muted">
              Searching notes...
            </p>
          ) : searchResults.length === 0 ? (
            <p className="px-2 py-4 text-[12px] text-hm-ink-muted">
              No matching text found.
            </p>
          ) : (
            <div className="space-y-2">
              {searchResults.map((res) => (
                <div
                  key={res.relPath}
                  className="rounded-[6px] border border-hm-border bg-hm-canvas p-2"
                >
                  <button
                    type="button"
                    onClick={() => onSelectPath(res.relPath)}
                    className="flex w-full items-center justify-between gap-1 text-left cursor-pointer"
                  >
                    <span className="truncate font-mono text-[12px] font-semibold text-hm-ink hover:text-hm-accent">
                      {res.relPath}
                    </span>
                    <span className="shrink-0 font-mono text-[11px] text-hm-ink-muted">
                      {res.matches.length}
                    </span>
                  </button>
                  {res.matches.length > 0 && (
                    <div className="mt-1.5 space-y-1">
                      {res.matches.map((m, idx) => (
                        <button
                          key={`${res.relPath}-${m.line}-${idx}`}
                          type="button"
                          onClick={() => onOpenSearchMatch(res.relPath, m.line)}
                          className="block w-full truncate rounded px-1.5 py-0.5 text-left font-mono text-[11px] text-hm-ink-muted hover:bg-hm-surface hover:text-hm-ink cursor-pointer"
                        >
                          <span className="text-hm-accent">L{m.line}:</span>{" "}
                          {m.text}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </ScrollArea>
    </section>
  );
}
