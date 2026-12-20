import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent } from "react";
import { VaultEditorSurface } from "@/components/dashboard/vault/VaultEditorSurface";
import { VaultEditorTabs } from "@/components/dashboard/vault/VaultEditorTabs";
import { VaultEditorToolbar } from "@/components/dashboard/vault/VaultEditorToolbar";
import { VaultFilePane } from "@/components/dashboard/vault/VaultFilePane";
import { VaultInspector } from "@/components/dashboard/vault/VaultInspector";
import {
  DeleteNoteDialog,
  NewFolderDialog,
  NewNoteDialog,
  RenameNoteDialog,
} from "@/components/dashboard/vault/VaultNoteDialogs";
import { VaultQuickSwitcher } from "@/components/dashboard/vault/VaultQuickSwitcher";
import { VaultStatusBar } from "@/components/dashboard/vault/VaultStatusBar";
import { useVaultContentSearch } from "@/components/dashboard/vault/useVaultContentSearch";
import { useVaultDocuments } from "@/components/dashboard/vault/useVaultDocuments";
import { useVaultEditorActions } from "@/components/dashboard/vault/useVaultEditorActions";
import { useVaultNoteActions } from "@/components/dashboard/vault/useVaultNoteActions";
import { useVaultImageUpload } from "@/components/dashboard/vault/useVaultImageUpload";
import { useVaultPaneSizes } from "@/components/dashboard/vault/useVaultPaneSizes";
import { useVaultShortcuts } from "@/components/dashboard/vault/useVaultShortcuts";
import { buildVaultFileMenu } from "@/components/dashboard/vault/vault-file-menu";
import {
  collectFolderOptions,
  filterNotesByQuery,
  findNoteLinks,
  type EditorMode,
  type FocusLineRequest,
  type LeftPaneTab,
  type RightPaneTab,
} from "@/components/dashboard/vault/vault-shared";
import {
  ContextMenuSurface,
  useContextMenu,
} from "@/components/ui/context-menu";
import type { DropdownOption } from "@/components/ui/dropdown-menu";
import type {
  GraphEdgeItem,
  GraphNodeItem,
  VaultAssetResult,
  VaultRenameResult,
  VaultSearchResult,
  VaultTreeEntry,
} from "@/data/types";
import {
  computeNoteStats,
  parseWikilinkTarget,
  extractHeadings,
  parseFrontmatterProperties,
  toggleMarkdownCheckbox,
} from "@/lib/vault-markdown";

const COMPACT_VAULT = "(width < 64rem)";

function subscribeToVaultWidth(notify: () => void) {
  const media = window.matchMedia?.(COMPACT_VAULT);
  media?.addEventListener("change", notify);
  return () => media?.removeEventListener("change", notify);
}

function isCompactVault() {
  return window.matchMedia?.(COMPACT_VAULT).matches ?? false;
}

export interface VaultViewProps {
  tree: VaultTreeEntry[];
  nodes: GraphNodeItem[];
  edges: GraphEdgeItem[];
  selectedPath: string | null;
  routeNote?: string;
  routeHeading?: string;
  onSelectPath: (relPath: string) => void;
  readVaultFile: (relPath: string) => Promise<string>;
  saveVaultFile: (relPath: string, content: string) => Promise<void>;
  createVaultFile: (relPath: string, content: string) => Promise<void>;
  deleteVaultFile: (relPath: string) => Promise<void>;
  createVaultFolder: (relPath: string) => Promise<void>;
  searchVaultContent: (query: string) => Promise<VaultSearchResult[]>;
  renameVaultFile: (
    fromRelPath: string,
    toRelPath: string
  ) => Promise<VaultRenameResult>;
  uploadVaultAsset: (
    filename: string,
    mimeType: string,
    dataBase64: string
  ) => Promise<VaultAssetResult>;
  onOpenInGraph: (slug: string) => void;
  onOpenTaskOnBoard?: (taskId: string) => void;
}

export function VaultView({
  tree,
  nodes,
  edges,
  selectedPath,
  routeNote,
  routeHeading,
  onSelectPath,
  readVaultFile,
  saveVaultFile,
  createVaultFile,
  deleteVaultFile,
  createVaultFolder,
  searchVaultContent,
  renameVaultFile,
  uploadVaultAsset,
  onOpenInGraph,
  onOpenTaskOnBoard,
}: VaultViewProps) {
  const [leftPaneTab, setLeftPaneTab] = useState<LeftPaneTab>("files");
  const [treeFilter, setTreeFilter] = useState("");
  const [contentQuery, setContentQuery] = useState("");

  const [expandedFolders, setExpandedFolders] = useState<
    Record<string, boolean>
  >({
    clusters: true,
    knowledge: true,
    tasks: true,
    logs: true,
  });
  const compact = useSyncExternalStore(subscribeToVaultWidth, isCompactVault);
  const [desktopFilesOpen, setDesktopFilesOpen] = useState(true);
  const [desktopInspectorOpen, setDesktopInspectorOpen] = useState(true);
  const [drawer, setDrawer] = useState<"files" | "inspector" | null>(null);
  const [compactMode, setCompactMode] = useState<"edit" | "preview">("edit");
  const leftPaneOpen = compact ? drawer === "files" : desktopFilesOpen;
  const rightPaneOpen = compact ? drawer === "inspector" : desktopInspectorOpen;
  const drawerTrigger = useRef<HTMLButtonElement | null>(null);
  const drawerClose = useRef<HTMLButtonElement>(null);

  const closeDrawer = () => {
    setDrawer(null);
    requestAnimationFrame(() => drawerTrigger.current?.focus());
  };

  const selectNoteFromDrawer = (path: string) => {
    onSelectPath(path);
    if (compact) closeDrawer();
  };

  useEffect(() => {
    if (compact && drawer) drawerClose.current?.focus();
  }, [compact, drawer]);

  const openDrawer = (pane: "files" | "inspector", event: MouseEvent<HTMLButtonElement>) => {
    drawerTrigger.current = event.currentTarget;
    setDrawer(pane);
  };
  const [rightPaneTab, setRightPaneTab] = useState<RightPaneTab>("links");
  const [propertiesOpen, setPropertiesOpen] = useState(true);

  const [desktopMode, setDesktopMode] = useState<EditorMode>("split");
  const editorMode = compact ? compactMode : desktopMode;
  const setEditorMode = (mode: EditorMode) => {
    if (!compact) setDesktopMode(mode);
    else if (mode !== "split") setCompactMode(mode);
  };
  const [headingLink, setHeadingLink] = useState<{ path: string; text: string; sequence: number }>();
  const headingSequence = useRef(0);
  const [focusLineRequest, setFocusLineRequest] =
    useState<FocusLineRequest | null>(null);

  const [quickSwitcherOpen, setQuickSwitcherOpen] = useState(false);
  const [quickQuery, setQuickQuery] = useState("");
  const [quickActiveIdx, setQuickActiveIdx] = useState(0);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const previewContainerRef = useRef<HTMLDivElement>(null);
  const editorSplitRef = useRef<HTMLDivElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const fileMenu = useContextMenu<VaultTreeEntry>();
  const panes = useVaultPaneSizes(editorSplitRef);

  const docs = useVaultDocuments({
    nodes,
    selectedPath,
    onSelectPath,
    readVaultFile,
    saveVaultFile,
    renameVaultFile,
  });
  const {
    activePath,
    content,
    isDirty,
    handleSave,
    setActiveContent,
    setStatusError,
    setStatusNotice,
    closeTab,
    performRenameOrMove,
  } = docs;

  const notes = useVaultNoteActions({
    onSelectPath,
    createVaultFile,
    deleteVaultFile,
    createVaultFolder,
    seedDocument: docs.seedDocument,
    performRenameOrMove,
    closeTab,
    setStatusError,
    setExpandedFolders,
  });

  const { searchResults, searching } = useVaultContentSearch(
    leftPaneTab === "search",
    contentQuery,
    searchVaultContent
  );

  const realNodes = useMemo(
    () => nodes.filter((n) => n.nodeType !== "phantom"),
    [nodes]
  );

  const editor = useVaultEditorActions({
    textareaRef,
    content,
    setActiveContent,
    realNodes,
  });
  const { insertSnippet } = editor;

  useVaultShortcuts({
    activePath,
    onSave: handleSave,
    onToggleQuickSwitcher: () => {
      setQuickQuery("");
      setQuickActiveIdx(0);
      setQuickSwitcherOpen((open) => !open);
    },
    onCycleEditorMode: () => {
      if (compact) setCompactMode((prev) => prev === "edit" ? "preview" : "edit");
      else setDesktopMode((prev) => prev === "split" ? "preview" : prev === "preview" ? "edit" : "split");
    },
  });

  const activeNode = useMemo(
    () => nodes.find((n) => n.relPath === activePath) ?? null,
    [activePath, nodes]
  );

  const { properties } = useMemo(
    () => parseFrontmatterProperties(content),
    [content]
  );

  const headings = useMemo(() => extractHeadings(content), [content]);
  const noteStats = useMemo(() => computeNoteStats(content), [content]);

  const { outgoingNodes, backlinkNodes } = useMemo(
    () => findNoteLinks(activeNode, nodes, edges),
    [activeNode, edges, nodes]
  );

  const wikilinkOptions = useMemo<DropdownOption[]>(
    () => [
      { value: "", label: "Insert [[link]]" },
      ...realNodes.map((n) => ({
        value: n.slug,
        label: `[[${n.slug}]]`,
        description: n.title,
        mono: true,
      })),
    ],
    [realNodes]
  );

  const folderOptions = useMemo(() => collectFolderOptions(tree), [tree]);

  const quickSwitcherResults = useMemo(
    () => filterNotesByQuery(realNodes, quickQuery),
    [quickQuery, realNodes]
  );

  const { handleImageFileUpload, handleFileInputChange } = useVaultImageUpload({
    activePath,
    uploadVaultAsset,
    insertSnippet,
    setStatusError,
    setStatusNotice,
  });

  const openBySlug = (value: string, heading?: string) => {
    const parsed = parseWikilinkTarget(value);
    const clean = parsed.slug;
    const direct = realNodes.find((node) => parseWikilinkTarget(node.relPath).slug === clean || node.slug === clean);
    const byTitle = direct || clean.includes("/") ? [] : realNodes.filter((node) => node.title.trim().toLowerCase() === clean);
    const destination = clean ? direct?.relPath ?? (byTitle.length === 1 ? byTitle[0]?.relPath : undefined) : activePath;
    if (!destination) {
      setStatusError(byTitle.length > 1
        ? `More than one note is named “${value}”. Use the full note path.`
        : `Linked note “${value}” was not found in the vault.`);
      return;
    }
    const section = heading ?? parsed.heading;
    setStatusError(null);
    setHeadingLink(section ? { path: destination, text: section, sequence: ++headingSequence.current } : undefined);
    if (section && editorMode === "edit") setEditorMode("preview");
    onSelectPath(destination);
  };

  const lastRoute = useRef<string | null>(null);
  useEffect(() => {
    if (!routeNote) { lastRoute.current = null; return; }
    if (realNodes.length === 0) return;
    const key = JSON.stringify([routeNote, routeHeading]);
    if (lastRoute.current === key) return;
    lastRoute.current = key;
    openBySlug(routeNote, routeHeading);
  });

  const requestFocusLine = (line: number) =>
    setFocusLineRequest((prev) => ({ line, seq: (prev?.seq ?? 0) + 1 }));

  const jumpToHeading = (headingId: string, line: number) => {
    if (editorMode === "split" || editorMode === "preview") {
      const target = previewContainerRef.current?.querySelector(
        `#${CSS.escape ? CSS.escape(headingId) : headingId}`
      );
      if (target && "scrollIntoView" in target) {
        (target as HTMLElement).scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      }
    }
    if (editorMode === "edit" || editorMode === "split") {
      requestFocusLine(line);
    }
  };

  const buildFileContextMenu = (entry: VaultTreeEntry) =>
    buildVaultFileMenu(entry, {
      onOpen: selectNoteFromDrawer,
      onRename: notes.openRenameDialog,
      onOpenInGraph,
      onDelete: notes.setDeleteTarget,
    });

  const taskIdFromPath =
    activePath && activePath.startsWith("tasks/")
      ? activePath.replace(/^tasks\//, "").replace(/\.md$/i, "").toUpperCase()
      : null;

  return (
    <>
      <div
        className="relative flex h-full min-h-0 w-full overflow-hidden bg-hm-surface"
        onKeyDown={(event) => {
          if (compact && drawer && event.key === "Escape" && !event.defaultPrevented) {
            event.preventDefault();
            closeDrawer();
          }
        }}
      >
        {compact && drawer && (
          <div className="absolute inset-0 z-10 bg-hm-ink/25" aria-hidden="true" onClick={closeDrawer} />
        )}
        {/* Pane 1: Collapsible & Resizable Vault Explorer + Full-Text Search */}
        {leftPaneOpen && (
          <>
            <VaultFilePane
              tree={tree}
              width={panes.leftWidth}
              drawerClose={compact ? drawerClose : undefined}
              onClose={compact ? closeDrawer : undefined}
              tab={leftPaneTab}
              onTabChange={setLeftPaneTab}
              treeFilter={treeFilter}
              onTreeFilterChange={setTreeFilter}
              contentQuery={contentQuery}
              onContentQueryChange={setContentQuery}
              searching={searching}
              searchResults={searchResults}
              expandedFolders={expandedFolders}
              setExpandedFolders={setExpandedFolders}
              dragOverFolder={notes.dragOverFolder}
              setDragOverFolder={notes.setDragOverFolder}
              onDropOnFolder={notes.handleDropOnFolder}
              activePath={activePath}
              drafts={docs.drafts}
              savedContents={docs.savedContents}
              onSelectPath={selectNoteFromDrawer}
              onOpenSearchMatch={(relPath, line) => {
                selectNoteFromDrawer(relPath);
                requestFocusLine(line);
              }}
              onNewNote={() => notes.setNewNoteOpen(true)}
              onNewFolder={() => notes.setNewFolderOpen(true)}
              onFileContextMenu={(e, entry) =>
                fileMenu.openAtPoint(
                  e,
                  `Actions for ${entry.name}`,
                  entry,
                  buildFileContextMenu(entry)
                )
              }
              onFileActionsMenu={(anchor, entry) =>
                fileMenu.openForElement(
                  anchor,
                  `Actions for ${entry.name}`,
                  entry,
                  buildFileContextMenu(entry)
                )
              }
            />
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize file explorer"
              title="Drag to resize · Double-click to reset"
              onMouseDown={(e) => panes.startResize("left", e.clientX)}
              onDoubleClick={panes.resetLeftWidth}
              className="hidden w-1 shrink-0 cursor-col-resize bg-hm-border/80 transition-colors hover:bg-hm-accent lg:block"
            />
          </>
        )}

        {/* Pane 2: Obsidian-Style Multi-Tab Editor & Live Preview */}
        <section
          aria-label="Markdown editor"
          inert={compact && drawer !== null}
          className="flex min-w-0 flex-1 h-full flex-col overflow-hidden bg-hm-canvas"
        >
          <VaultEditorTabs
            openTabs={docs.openTabs}
            activePath={activePath}
            drafts={docs.drafts}
            savedContents={docs.savedContents}
            leftPaneOpen={leftPaneOpen}
            rightPaneOpen={rightPaneOpen}
            onToggleLeftPane={(event) => compact ? openDrawer("files", event) : setDesktopFilesOpen((open) => !open)}
            onToggleRightPane={(event) => compact ? openDrawer("inspector", event) : setDesktopInspectorOpen((open) => !open)}
            onSelectPath={onSelectPath}
            onCloseTab={closeTab}
            onNewNote={() => notes.setNewNoteOpen(true)}
            onOpenQuickSwitcher={() => {
              setQuickQuery("");
              setQuickActiveIdx(0);
              setQuickSwitcherOpen(true);
            }}
          />

          <VaultEditorToolbar
            activePath={activePath}
            editorMode={editorMode}
            onEditorModeChange={setEditorMode}
            compact={compact}
            insertSnippet={insertSnippet}
            wrapSelection={editor.wrapSelection}
            imageInputRef={imageInputRef}
            onImageInputChange={handleFileInputChange}
            wikilinkOptions={wikilinkOptions}
            onInsertWikilink={editor.insertWikilinkAtCursor}
            isDirty={isDirty}
            saving={docs.saving}
            onSave={() => void handleSave()}
          />

          <VaultEditorSurface
            activePath={activePath}
            loadingFile={docs.loadingFile}
            statusError={docs.statusError}
            statusNotice={docs.statusNotice}
            onDismissNotice={() => setStatusNotice(null)}
            editorMode={editorMode}
            splitRatio={panes.splitRatio}
            editorSplitRef={editorSplitRef}
            previewContainerRef={previewContainerRef}
            textareaRef={textareaRef}
            content={content}
            onEditorChange={editor.handleEditorChange}
            onEditorKeyDown={editor.handleEditorKeyDown}
            onPasteImage={(file) => void handleImageFileUpload(file)}
            focusLineRequest={focusLineRequest}
            wikiSuggest={editor.wikiSuggest}
            wikiSuggestions={editor.wikiSuggestions}
            onApplyWikiSuggestion={editor.applyWikiSuggestion}
            onSplitResizeStart={(clientX) => panes.startResize("split", clientX)}
            onSplitReset={panes.resetSplitRatio}
            properties={properties}
            propertiesOpen={propertiesOpen}
            onToggleProperties={() => setPropertiesOpen((v) => !v)}
            onOpenSlug={openBySlug}
            headingRequest={headingLink?.path === activePath && activePath in docs.savedContents ? headingLink : undefined}
            onToggleCheckbox={(idx) =>
              setActiveContent((prev) => toggleMarkdownCheckbox(prev, idx))
            }
          />

          {/* Editor status bar */}
          <VaultStatusBar
            backlinkCount={backlinkNodes.length}
            outgoingCount={outgoingNodes.length}
            noteStats={noteStats}
            taskIdFromPath={taskIdFromPath}
            onOpenTaskOnBoard={onOpenTaskOnBoard}
            autoSaveEnabled={docs.autoSaveEnabled}
            onToggleAutoSave={() => docs.setAutoSaveEnabled((v) => !v)}
            saving={docs.saving}
            isDirty={isDirty}
            activePath={activePath}
          />
        </section>

        {/* Pane 3: Collapsible & Resizable Right Inspector (Outline · Links · Local Graph) */}
        {rightPaneOpen && (
          <>
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize inspector pane"
              title="Drag to resize · Double-click to reset"
              onMouseDown={(e) => panes.startResize("right", e.clientX)}
              onDoubleClick={panes.resetRightWidth}
              className="hidden w-1 shrink-0 cursor-col-resize bg-hm-border/80 transition-colors hover:bg-hm-accent xl:block"
            />
            <VaultInspector
              width={panes.rightWidth}
              drawerClose={compact ? drawerClose : undefined}
              onClose={compact ? closeDrawer : undefined}
              tab={rightPaneTab}
              onTabChange={setRightPaneTab}
              activeNode={activeNode}
              nodes={nodes}
              edges={edges}
              outgoingNodes={outgoingNodes}
              backlinkNodes={backlinkNodes}
              headings={headings}
              onJumpToHeading={jumpToHeading}
              onOpenSlug={openBySlug}
              onOpenInGraph={onOpenInGraph}
            />
          </>
        )}
      </div>

      <ContextMenuSurface state={fileMenu.state} onClose={fileMenu.close} />

      {/* Quick Switcher (⌘K) */}
      <VaultQuickSwitcher
        open={quickSwitcherOpen}
        onClose={() => setQuickSwitcherOpen(false)}
        query={quickQuery}
        onQueryChange={(value) => {
          setQuickQuery(value);
          setQuickActiveIdx(0);
        }}
        activeIdx={quickActiveIdx}
        setActiveIdx={setQuickActiveIdx}
        results={quickSwitcherResults}
        onOpenNote={(relPath) => {
          onSelectPath(relPath);
          setQuickSwitcherOpen(false);
        }}
        onCreateFromQuery={(name) => {
          notes.setNewNoteName(name);
          setQuickSwitcherOpen(false);
          notes.setNewNoteOpen(true);
        }}
      />

      <RenameNoteDialog
        open={Boolean(notes.renameTarget)}
        onClose={() => notes.setRenameTarget(null)}
        onSubmit={(e) => void notes.handleRenameSubmit(e)}
        folder={notes.renameFolder}
        onFolderChange={notes.setRenameFolder}
        name={notes.renameName}
        onNameChange={notes.setRenameName}
        folderOptions={folderOptions}
      />

      <NewNoteDialog
        open={notes.newNoteOpen}
        onClose={() => notes.setNewNoteOpen(false)}
        onSubmit={(e) => void notes.handleCreateNote(e)}
        folder={notes.newNoteFolder}
        onFolderChange={notes.setNewNoteFolder}
        name={notes.newNoteName}
        onNameChange={notes.setNewNoteName}
        folderOptions={folderOptions}
      />

      <NewFolderDialog
        open={notes.newFolderOpen}
        onClose={() => notes.setNewFolderOpen(false)}
        onSubmit={(e) => void notes.handleCreateFolder(e)}
        name={notes.newFolderName}
        onNameChange={notes.setNewFolderName}
      />

      <DeleteNoteDialog
        target={notes.deleteTarget}
        onClose={() => notes.setDeleteTarget(null)}
        onConfirm={() => void notes.handleConfirmDelete()}
      />
    </>
  );
}
