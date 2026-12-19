import { X } from "lucide-react";
import type { KeyboardEvent, RefObject } from "react";
import { VaultMarkdownEditor } from "@/components/dashboard/VaultMarkdownEditor";
import { MarkdownView } from "@/components/ui/markdown-view";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { GraphNodeItem } from "@/data/types";
import type { VaultProperty } from "@/lib/vault-markdown";
import { VaultPropertiesCard } from "./VaultPropertiesCard";
import type {
  EditorMode,
  FocusLineRequest,
  WikiSuggestState,
} from "./vault-shared";

export interface VaultEditorSurfaceProps {
  activePath: string | null;
  loadingFile: boolean;
  statusError: string | null;
  statusNotice: string | null;
  onDismissNotice: () => void;
  editorMode: EditorMode;
  splitRatio: number;
  editorSplitRef: RefObject<HTMLDivElement | null>;
  previewContainerRef: RefObject<HTMLDivElement | null>;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  content: string;
  onEditorChange: (nextVal: string, cursorPos: number) => void;
  onEditorKeyDown: (e: KeyboardEvent<HTMLTextAreaElement>) => void;
  onPasteImage: (file: File) => void;
  focusLineRequest: FocusLineRequest | null;
  wikiSuggest: WikiSuggestState | null;
  wikiSuggestions: GraphNodeItem[];
  onApplyWikiSuggestion: (slug: string) => void;
  onSplitResizeStart: (clientX: number) => void;
  onSplitReset: () => void;
  properties: VaultProperty[];
  propertiesOpen: boolean;
  onToggleProperties: () => void;
  onOpenSlug: (slug: string, heading?: string) => void;
  headingRequest?: { text: string; sequence: number };
  onToggleCheckbox: (idx: number) => void;
}

/** Status banners plus the edit / split / preview body of the vault editor. */
export function VaultEditorSurface({
  activePath,
  loadingFile,
  statusError,
  statusNotice,
  onDismissNotice,
  editorMode,
  splitRatio,
  editorSplitRef,
  previewContainerRef,
  textareaRef,
  content,
  onEditorChange,
  onEditorKeyDown,
  onPasteImage,
  focusLineRequest,
  wikiSuggest,
  wikiSuggestions,
  onApplyWikiSuggestion,
  onSplitResizeStart,
  onSplitReset,
  properties,
  propertiesOpen,
  onToggleProperties,
  onOpenSlug,
  headingRequest,
  onToggleCheckbox,
}: VaultEditorSurfaceProps) {
  return (
    <>
      {statusError && (
        <div className="shrink-0 border-b border-hm-crimson-border bg-hm-crimson-tint px-4 py-1.5 text-[12px] text-hm-crimson-ink">
          {statusError}
        </div>
      )}
      {statusNotice && !statusError && (
        <div className="flex shrink-0 items-center justify-between border-b border-hm-accent-border bg-hm-accent-tint/60 px-4 py-1.5 text-[12px] text-hm-accent">
          <span>{statusNotice}</span>
          <button
            type="button"
            onClick={onDismissNotice}
            aria-label="Dismiss notice"
            className="cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {!activePath ? (
        <div className="flex flex-1 items-center justify-center p-6 text-[13px] text-hm-ink-muted">
          Select a Markdown note from the file tree or press{" "}
          <kbd className="mx-1 rounded border border-hm-border bg-hm-surface px-1.5 py-0.5 font-mono text-[11px]">
            ⌘K
          </kbd>{" "}
          to open Quick Switcher.
        </div>
      ) : loadingFile ? (
        <div className="p-3 sm:p-5">
          <div className="h-40 animate-pulse rounded-[8px] bg-hm-subtle" />
        </div>
      ) : (
        <div
          ref={editorSplitRef}
          className="relative flex min-h-0 flex-1 overflow-hidden"
        >
          {(editorMode === "edit" || editorMode === "split") && (
            <div
              style={
                editorMode === "split" ? { width: `${splitRatio}%` } : undefined
              }
              className={`relative flex min-w-0 h-full flex-col overflow-hidden ${
                editorMode === "edit" ? "flex-1" : "shrink-0"
              }`}
            >
              <VaultMarkdownEditor
                value={content}
                textareaRef={textareaRef}
                onChange={onEditorChange}
                onPasteImage={onPasteImage}
                focusLineRequest={focusLineRequest}
                onKeyDown={onEditorKeyDown}
              />

              {/* Live [[Wikilink]] Autocomplete Popover */}
              {wikiSuggest && wikiSuggestions.length > 0 && (
                <div
                  role="listbox"
                  aria-label="Wikilink suggestions"
                  className="hm-menu-surface absolute bottom-4 left-12 z-20 w-72 overflow-hidden rounded-[8px] border border-hm-border bg-hm-surface shadow-[0_12px_28px_-12px_rgba(23,22,20,0.22)]"
                >
                  <div className="border-b border-hm-border bg-hm-subtle/60 px-2.5 py-1 text-[11px] font-medium text-hm-ink-muted">
                    Link Note (↑↓ · Enter)
                  </div>
                  <ScrollArea viewportClassName="max-h-48">
                    <div className="p-1">
                      {wikiSuggestions.map((node, idx) => (
                        <button
                          key={node.id}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            onApplyWikiSuggestion(node.slug);
                          }}
                          className={`flex w-full items-center justify-between gap-2 rounded-[6px] px-2 py-1.5 text-left text-[12px] cursor-pointer ${
                            idx === wikiSuggest.activeIdx
                              ? "bg-hm-accent-tint text-hm-accent"
                              : "text-hm-ink hover:bg-hm-subtle"
                          }`}
                        >
                          <span className="truncate font-mono">
                            [[{node.slug}]]
                          </span>
                          <span className="truncate text-[11px] text-hm-ink-muted">
                            {node.nodeType}
                          </span>
                        </button>
                      ))}
                    </div>
                  </ScrollArea>
                </div>
              )}
            </div>
          )}

          {editorMode === "split" && (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize split editor"
              title="Drag to resize · Double-click to reset"
              onMouseDown={(e) => onSplitResizeStart(e.clientX)}
              onDoubleClick={onSplitReset}
              className="w-1 shrink-0 cursor-col-resize bg-hm-border/80 transition-colors hover:bg-hm-accent"
            />
          )}

          {(editorMode === "preview" || editorMode === "split") && (
            <ScrollArea
              viewportRef={previewContainerRef}
              className="min-w-0 flex-1 h-full bg-hm-canvas"
            >
              <div className="p-5">
                <div className="mx-auto max-w-[74ch] space-y-4">
                  {properties.length > 0 && (
                    <VaultPropertiesCard
                      properties={properties}
                      open={propertiesOpen}
                      onToggle={onToggleProperties}
                      onOpenSlug={onOpenSlug}
                    />
                  )}

                  <div className="rounded-[10px] border border-hm-border bg-hm-surface p-5">
                    <MarkdownView
                      markdown={content}
                      headingRequest={headingRequest}
                      onSelectWikilink={onOpenSlug}
                      onToggleCheckbox={onToggleCheckbox}
                    />
                  </div>
                </div>
              </div>
            </ScrollArea>
          )}
        </div>
      )}
    </>
  );
}
