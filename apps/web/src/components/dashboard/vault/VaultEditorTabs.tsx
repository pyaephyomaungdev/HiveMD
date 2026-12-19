import { Command, FilePlus2, PanelLeft, PanelRight, X } from "lucide-react";
import type { MouseEvent } from "react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { isPathDirty } from "./vault-shared";

export interface VaultEditorTabsProps {
  openTabs: string[];
  activePath: string | null;
  drafts: Record<string, string>;
  savedContents: Record<string, string>;
  leftPaneOpen: boolean;
  rightPaneOpen: boolean;
  onToggleLeftPane: (event: MouseEvent<HTMLButtonElement>) => void;
  onToggleRightPane: (event: MouseEvent<HTMLButtonElement>) => void;
  onSelectPath: (relPath: string) => void;
  onCloseTab: (relPath: string) => void;
  onNewNote: () => void;
  onOpenQuickSwitcher: () => void;
}

/** Strip of open-note tabs with the pane toggles and the ⌘K launcher. */
export function VaultEditorTabs({
  openTabs,
  activePath,
  drafts,
  savedContents,
  leftPaneOpen,
  rightPaneOpen,
  onToggleLeftPane,
  onToggleRightPane,
  onSelectPath,
  onCloseTab,
  onNewNote,
  onOpenQuickSwitcher,
}: VaultEditorTabsProps) {
  return (
    <div className="flex h-9 shrink-0 items-center gap-1 border-b border-hm-border bg-hm-subtle/60 px-2">
      <button
        type="button"
        onClick={onToggleLeftPane}
        aria-expanded={leftPaneOpen}
        aria-controls={leftPaneOpen ? "vault-files" : undefined}
        aria-label={leftPaneOpen ? "Hide file explorer" : "Show file explorer"}
        title={leftPaneOpen ? "Hide file explorer" : "Show file explorer"}
        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] text-hm-ink-muted hover:bg-hm-surface hover:text-hm-ink cursor-pointer"
      >
        <PanelLeft className="h-3.5 w-3.5" />
      </button>

      <ScrollArea
        orientation="horizontal"
        className="min-w-0 flex-1 h-full"
        viewportClassName="flex items-center"
        scrollbarClassName="h-1.5"
      >
        <div className="flex items-center gap-1 py-1">
          {openTabs.map((tabPath) => {
            const fileName = tabPath.split("/").pop() ?? tabPath;
            const isTabActive = tabPath === activePath;
            const isTabDirty = isPathDirty(drafts, savedContents, tabPath);
            return (
              <div
                key={tabPath}
                className={`group flex h-7 max-w-[180px] shrink-0 items-center gap-1.5 rounded-[6px] border px-2 text-[12px] transition-colors ${
                  isTabActive
                    ? "border-hm-border bg-hm-surface font-medium text-hm-ink"
                    : "border-transparent text-hm-ink-muted hover:bg-hm-surface/70 hover:text-hm-ink"
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectPath(tabPath)}
                  className="flex min-w-0 items-center gap-1.5 truncate font-mono cursor-pointer"
                  title={tabPath}
                >
                  <span className="truncate">{fileName}</span>
                  {isTabDirty && (
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-hm-amber" />
                  )}
                </button>
                {openTabs.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Close ${fileName}`}
                    onClick={() => onCloseTab(tabPath)}
                    className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-hm-ink-muted hover:bg-hm-subtle hover:text-hm-ink cursor-pointer"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                )}
              </div>
            );
          })}
          <button
            type="button"
            onClick={onNewNote}
            aria-label="New tab note"
            title="Create new note"
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] text-hm-ink-muted hover:bg-hm-surface hover:text-hm-ink cursor-pointer"
          >
            <FilePlus2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </ScrollArea>

      <button
        type="button"
        onClick={onOpenQuickSwitcher}
        aria-label="Quick Switcher"
        title="Quick Switcher (⌘K)"
        className="hidden h-6 shrink-0 items-center gap-1 rounded-[6px] border border-hm-border bg-hm-surface px-2 font-mono text-[11px] text-hm-ink-muted hover:text-hm-ink sm:inline-flex cursor-pointer"
      >
        <Command className="h-3 w-3" />
        <span>K</span>
      </button>
      <button
        type="button"
        onClick={onToggleRightPane}
        aria-expanded={rightPaneOpen}
        aria-controls={rightPaneOpen ? "vault-inspector" : undefined}
        aria-label={rightPaneOpen ? "Hide inspector pane" : "Show inspector pane"}
        title={rightPaneOpen ? "Hide inspector pane" : "Show inspector pane"}
        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] text-hm-ink-muted hover:bg-hm-surface hover:text-hm-ink cursor-pointer"
      >
        <PanelRight className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
