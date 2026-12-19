import {
  Bold,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Code2,
  Command,
  Copy,
  FilePenLine,
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Heading1,
  Heading2,
  ImagePlus,
  Italic,
  Kanban,
  Link2,
  ListTree,
  MessageSquareQuote,
  MoreHorizontal,
  Network,
  PanelLeft,
  PanelRight,
  Save,
  Search,
  Table2,
  Trash2,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from "react";
import { VaultLocalGraph } from "@/components/dashboard/VaultLocalGraph";
import { VaultMarkdownEditor } from "@/components/dashboard/VaultMarkdownEditor";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ContextMenuSurface,
  useContextMenu,
  type ContextMenuEntry,
} from "@/components/ui/context-menu";
import {
  DropdownSelect,
  type DropdownOption,
} from "@/components/ui/dropdown-menu";
import { MarkdownView } from "@/components/ui/markdown-view";
import { NativeDialog } from "@/components/ui/native-dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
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
  extractHeadings,
  parseFrontmatterProperties,
  toggleMarkdownCheckbox,
} from "@/lib/vault-markdown";

type EditorMode = "edit" | "split" | "preview";
const COMPACT_VAULT = "(width < 64rem)";

function subscribeToVaultWidth(notify: () => void) {
  const media = window.matchMedia?.(COMPACT_VAULT);
  media?.addEventListener("change", notify);
  return () => media?.removeEventListener("change", notify);
}

function isCompactVault() {
  return window.matchMedia?.(COMPACT_VAULT).matches ?? false;
}

type LeftPaneTab = "files" | "search";
type RightPaneTab = "outline" | "links" | "local";

export interface VaultViewProps {
  tree: VaultTreeEntry[];
  nodes: GraphNodeItem[];
  edges: GraphEdgeItem[];
  selectedPath: string | null;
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

const NOTE_FOLDER_OPTIONS = [
  { value: "knowledge", label: "knowledge/" },
  { value: "clusters", label: "clusters/" },
  { value: "tasks", label: "tasks/" },
  { value: "logs", label: "logs/" },
] as const;

export function VaultView({
  tree,
  nodes,
  edges,
  selectedPath,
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
  const [searchResults, setSearchResults] = useState<VaultSearchResult[]>([]);
  const [searching, setSearching] = useState(false);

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
  const [rightPaneTab, setRightPaneTab] = useState<RightPaneTab>("links");
  const [propertiesOpen, setPropertiesOpen] = useState(true);

  const [leftWidth, setLeftWidth] = useState(244);
  const [rightWidth, setRightWidth] = useState(264);
  const [splitRatio, setSplitRatio] = useState(50);

  const [autoSaveEnabled, setAutoSaveEnabled] = useState<boolean>(() => {
    try {
      const stored = window.localStorage.getItem("hivemark.vaultAutoSave");
      return stored === null ? true : stored === "true";
    } catch {
      return true;
    }
  });

  const [desktopMode, setDesktopMode] = useState<EditorMode>("split");
  const editorMode = compact ? compactMode : desktopMode;
  const [openTabs, setOpenTabs] = useState<string[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [savedContents, setSavedContents] = useState<Record<string, string>>(
    {}
  );
  const [loadingFile, setLoadingFile] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [focusLineRequest, setFocusLineRequest] = useState<{
    line: number;
    seq: number;
  } | null>(null);

  const [quickSwitcherOpen, setQuickSwitcherOpen] = useState(false);
  const [quickQuery, setQuickQuery] = useState("");
  const [quickActiveIdx, setQuickActiveIdx] = useState(0);

  const [wikiSuggest, setWikiSuggest] = useState<{
    startIdx: number;
    query: string;
    activeIdx: number;
  } | null>(null);

  const [newNoteOpen, setNewNoteOpen] = useState(false);
  const [newNoteFolder, setNewNoteFolder] = useState<string>("knowledge");
  const [newNoteName, setNewNoteName] = useState("");
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [renameTarget, setRenameTarget] = useState<string | null>(null);
  const [renameFolder, setRenameFolder] = useState<string>("knowledge");
  const [renameName, setRenameName] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [dragOverFolder, setDragOverFolder] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const previewContainerRef = useRef<HTMLDivElement>(null);
  const editorSplitRef = useRef<HTMLDivElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const fileMenu = useContextMenu<VaultTreeEntry>();

  const activePath = useMemo(() => {
    if (selectedPath) return selectedPath;
    const defaultNode =
      nodes.find((n) => n.relPath === "knowledge/auth-schema.md") ??
      nodes.find((n) => n.nodeType !== "phantom");
    return defaultNode?.relPath ?? null;
  }, [nodes, selectedPath]);

  // Persist auto-save preference
  useEffect(() => {
    try {
      window.localStorage.setItem(
        "hivemark.vaultAutoSave",
        String(autoSaveEnabled)
      );
    } catch {
      // Ignore storage errors in restricted environments
    }
  }, [autoSaveEnabled]);

  // Keep openTabs in sync when activePath changes
  useEffect(() => {
    if (!activePath) return;
    setOpenTabs((prev) =>
      prev.includes(activePath) ? prev : [...prev, activePath]
    );
  }, [activePath]);

  const activeNodeHash = useMemo(
    () => nodes.find((n) => n.relPath === activePath)?.contentHash ?? null,
    [activePath, nodes]
  );

  // Load or refresh file content when switching files or when the remote hash changes while clean
  useEffect(() => {
    if (!activePath) return;
    const isLoaded = activePath in savedContents;
    const isCurrentDirty =
      isLoaded && (drafts[activePath] ?? "") !== (savedContents[activePath] ?? "");
    if (isLoaded && isCurrentDirty) return;
    let cancelled = false;
    if (!isLoaded) {
      setLoadingFile(true);
    }
    setStatusError(null);
    void readVaultFile(activePath)
      .then((raw) => {
        if (cancelled) return;
        setSavedContents((prev) =>
          prev[activePath] === raw ? prev : { ...prev, [activePath]: raw }
        );
        setDrafts((prev) =>
          !(activePath in prev) || !isCurrentDirty
            ? prev[activePath] === raw
              ? prev
              : { ...prev, [activePath]: raw }
            : prev
        );
        setLoadingFile(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setStatusError(
          err instanceof Error ? err.message : "Failed to load note"
        );
        setLoadingFile(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeNodeHash, activePath, readVaultFile]);

  const content = activePath ? (drafts[activePath] ?? "") : "";
  const savedContent = activePath ? (savedContents[activePath] ?? "") : "";
  const isDirty = Boolean(activePath) && content !== savedContent;

  const setActiveContent = useCallback(
    (updater: string | ((prev: string) => string)) => {
      if (!activePath) return;
      setDrafts((prev) => {
        const current = prev[activePath] ?? "";
        const next = typeof updater === "function" ? updater(current) : updater;
        return { ...prev, [activePath]: next };
      });
    },
    [activePath]
  );

  const handleSave = useCallback(async () => {
    if (!activePath || saving) return;
    setSaving(true);
    setStatusError(null);
    try {
      await saveVaultFile(activePath, content);
      setSavedContents((prev) => ({ ...prev, [activePath]: content }));
    } catch (err) {
      setStatusError(
        err instanceof Error ? err.message : "Failed to save note"
      );
    } finally {
      setSaving(false);
    }
  }, [activePath, content, saveVaultFile, saving]);

  // Debounced auto-save (1000ms after last edit)
  useEffect(() => {
    if (!autoSaveEnabled || !isDirty || !activePath || saving) return;
    const timer = window.setTimeout(() => {
      void handleSave();
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [activePath, autoSaveEnabled, content, handleSave, isDirty, saving]);

  // Full-text content search (180ms debounce)
  useEffect(() => {
    if (leftPaneTab !== "search") return;
    const q = contentQuery.trim();
    if (!q) {
      setSearchResults([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(() => {
      void searchVaultContent(q)
        .then((res) => {
          if (!cancelled) {
            setSearchResults(res);
            setSearching(false);
          }
        })
        .catch(() => {
          if (!cancelled) setSearching(false);
        });
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [contentQuery, leftPaneTab, searchVaultContent]);

  const wrapSelection = useCallback(
    (before: string, after: string, fallbackText: string) => {
      const el = textareaRef.current;
      if (!el) {
        setActiveContent((prev) => `${prev}${before}${fallbackText}${after}`);
        return;
      }
      const start = el.selectionStart ?? content.length;
      const end = el.selectionEnd ?? content.length;
      const selected = content.slice(start, end) || fallbackText;
      const next = `${content.slice(0, start)}${before}${selected}${after}${content.slice(end)}`;
      setActiveContent(next);
      requestAnimationFrame(() => {
        el.focus();
        const cursorStart = start + before.length;
        el.setSelectionRange(cursorStart, cursorStart + selected.length);
      });
    },
    [content, setActiveContent]
  );

  const insertSnippet = useCallback(
    (snippet: string) => {
      const el = textareaRef.current;
      if (!el) {
        setActiveContent((prev) => `${prev}\n${snippet}`);
        return;
      }
      const start = el.selectionStart ?? content.length;
      const end = el.selectionEnd ?? content.length;
      const needsNewline = start > 0 && content[start - 1] !== "\n";
      const prefix = needsNewline ? "\n" : "";
      const next = `${content.slice(0, start)}${prefix}${snippet}${content.slice(end)}`;
      setActiveContent(next);
      requestAnimationFrame(() => {
        el.focus();
        const pos = start + prefix.length + snippet.length;
        el.setSelectionRange(pos, pos);
      });
    },
    [content, setActiveContent]
  );

  // Keyboard shortcuts: Cmd/Ctrl+S save, Cmd/Ctrl+K quick switcher, Cmd/Ctrl+E cycle mode
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const key = e.key.toLowerCase();
      if (key === "s" && activePath) {
        e.preventDefault();
        void handleSave();
      } else if (key === "k") {
        e.preventDefault();
        setQuickQuery("");
        setQuickActiveIdx(0);
        setQuickSwitcherOpen((open) => !open);
      } else if (key === "e") {
        e.preventDefault();
        if (compact) {
          setCompactMode((prev) => prev === "edit" ? "preview" : "edit");
        } else {
          setDesktopMode((prev) =>
            prev === "split" ? "preview" : prev === "preview" ? "edit" : "split"
          );
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activePath, compact, handleSave]);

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

  const { outgoingNodes, backlinkNodes } = useMemo(() => {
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
  }, [activeNode, edges, nodes]);

  const realNodes = useMemo(
    () => nodes.filter((n) => n.nodeType !== "phantom"),
    [nodes]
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

  const folderOptions = useMemo<DropdownOption[]>(() => {
    const folders = new Set<string>(
      NOTE_FOLDER_OPTIONS.map((o) => o.value)
    );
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
  }, [tree]);

  const quickSwitcherResults = useMemo(() => {
    const q = quickQuery.trim().toLowerCase();
    if (!q) return realNodes;
    return realNodes.filter(
      (n) =>
        n.title.toLowerCase().includes(q) ||
        n.slug.toLowerCase().includes(q) ||
        n.relPath.toLowerCase().includes(q)
    );
  }, [quickQuery, realNodes]);

  const wikiSuggestions = useMemo(() => {
    if (!wikiSuggest) return [];
    const q = wikiSuggest.query.toLowerCase();
    return realNodes
      .filter(
        (n) =>
          !q ||
          n.slug.toLowerCase().includes(q) ||
          n.title.toLowerCase().includes(q)
      )
      .slice(0, 7);
  }, [realNodes, wikiSuggest]);

  const insertWikilinkAtCursor = (slug: string) => {
    if (!slug) return;
    const token = `[[${slug}]]`;
    const el = textareaRef.current;
    if (!el) {
      setActiveContent(
        (prev) => `${prev}${prev.endsWith("\n") || !prev ? "" : "\n"}${token}`
      );
      return;
    }
    const start = el.selectionStart ?? content.length;
    const end = el.selectionEnd ?? content.length;
    const next = `${content.slice(0, start)}${token}${content.slice(end)}`;
    setActiveContent(next);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + token.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const applyWikiSuggestion = (slug: string) => {
    if (!wikiSuggest || !textareaRef.current) return;
    const el = textareaRef.current;
    const cursorPos = el.selectionStart ?? content.length;
    const token = `[[${slug}]]`;
    const next = `${content.slice(0, wikiSuggest.startIdx)}${token}${content.slice(cursorPos)}`;
    setActiveContent(next);
    setWikiSuggest(null);
    requestAnimationFrame(() => {
      el.focus();
      const pos = wikiSuggest.startIdx + token.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const handleEditorChange = (nextVal: string, cursorPos: number) => {
    setActiveContent(nextVal);
    const beforeCursor = nextVal.slice(0, cursorPos);
    const openIdx = beforeCursor.lastIndexOf("[[");
    if (openIdx !== -1) {
      const afterOpen = beforeCursor.slice(openIdx + 2);
      if (
        !afterOpen.includes("]]") &&
        !afterOpen.includes("\n") &&
        afterOpen.length <= 40
      ) {
        setWikiSuggest({
          startIdx: openIdx,
          query: afterOpen,
          activeIdx: 0,
        });
        return;
      }
    }
    setWikiSuggest(null);
  };

  const handleImageFileUpload = useCallback(
    async (file: File) => {
      if (!activePath) return;
      setStatusError(null);
      try {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result ?? ""));
          reader.onerror = () => reject(new Error("Failed to read image"));
          reader.readAsDataURL(file);
        });
        const uploaded = await uploadVaultAsset(
          file.name || "pasted-image.png",
          file.type || "image/png",
          dataUrl
        );
        const alt = file.name.replace(/\.[^.]+$/, "") || "image";
        insertSnippet(`![${alt}](${uploaded.url})`);
        setStatusNotice(`Attached ${uploaded.relPath}`);
      } catch (err) {
        setStatusError(
          err instanceof Error ? err.message : "Failed to upload image"
        );
      }
    },
    [activePath, insertSnippet, uploadVaultAsset]
  );

  const handleFileInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) {
      void handleImageFileUpload(file);
    }
  };

  const openBySlug = (slug: string) => {
    const clean = slug.toLowerCase();
    const target = nodes.find(
      (n) => n.slug === clean && n.nodeType !== "phantom"
    );
    if (target) {
      onSelectPath(target.relPath);
    }
  };

  const closeTab = (relPath: string) => {
    const remaining = openTabs.filter((p) => p !== relPath);
    setOpenTabs(remaining);
    if (activePath === relPath) {
      onSelectPath(remaining[remaining.length - 1] ?? "");
    }
  };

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
      setFocusLineRequest((prev) => ({ line, seq: (prev?.seq ?? 0) + 1 }));
    }
  };

  const performRenameOrMove = useCallback(
    async (fromRelPath: string, toRelPath: string) => {
      setStatusError(null);
      try {
        const result = await renameVaultFile(fromRelPath, toRelPath);
        setOpenTabs((prev) =>
          prev.map((p) => (p === result.fromRelPath ? result.toRelPath : p))
        );
        setSavedContents((prev) => {
          const next = { ...prev };
          delete next[result.fromRelPath];
          for (const updated of result.updatedFiles) {
            delete next[updated];
          }
          return next;
        });
        setDrafts((prev) => {
          const next = { ...prev };
          const oldDraft = next[result.fromRelPath];
          delete next[result.fromRelPath];
          if (oldDraft !== undefined) {
            next[result.toRelPath] = oldDraft;
          }
          for (const updated of result.updatedFiles) {
            if (updated !== result.toRelPath) {
              delete next[updated];
            }
          }
          return next;
        });
        if (activePath === result.fromRelPath) {
          onSelectPath(result.toRelPath);
        }
        setStatusNotice(
          result.updatedFiles.length > 0
            ? `Moved to ${result.toRelPath} · updated [[wikilinks]] in ${result.updatedFiles.length} note(s)`
            : `Moved to ${result.toRelPath}`
        );
      } catch (err) {
        setStatusError(
          err instanceof Error ? err.message : "Failed to rename or move note"
        );
      }
    },
    [activePath, onSelectPath, renameVaultFile]
  );

  const openRenameDialog = (relPath: string) => {
    const parts = relPath.split("/");
    const file = parts.pop() ?? relPath;
    const folder = parts.join("/") || "knowledge";
    setRenameTarget(relPath);
    setRenameFolder(folder);
    setRenameName(file);
  };

  const handleRenameSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!renameTarget) return;
    const rawName = renameName.trim();
    if (!rawName) return;
    const cleanName = rawName.toLowerCase().endsWith(".md")
      ? rawName
      : `${rawName}.md`;
    const toRelPath = `${renameFolder}/${cleanName}`;
    const fromRelPath = renameTarget;
    setRenameTarget(null);
    await performRenameOrMove(fromRelPath, toRelPath);
  };

  const startResize = (
    kind: "left" | "right" | "split",
    startX: number
  ) => {
    const startVal =
      kind === "left" ? leftWidth : kind === "right" ? rightWidth : splitRatio;

    const onMove = (ev: MouseEvent) => {
      if (kind === "left") {
        setLeftWidth(Math.min(380, Math.max(180, startVal + (ev.clientX - startX))));
      } else if (kind === "right") {
        setRightWidth(Math.min(380, Math.max(210, startVal - (ev.clientX - startX))));
      } else if (editorSplitRef.current) {
        const rect = editorSplitRef.current.getBoundingClientRect();
        if (rect.width > 0) {
          const pct = ((ev.clientX - rect.left) / rect.width) * 100;
          setSplitRatio(Math.min(75, Math.max(25, Math.round(pct))));
        }
      }
    };

    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const buildFileContextMenu = (entry: VaultTreeEntry): ContextMenuEntry[] => {
    const slug = entry.name.replace(/\.md$/i, "").toLowerCase();
    return [
      {
        id: "open-note",
        label: "Open Note",
        icon: <FileText className="h-3.5 w-3.5" />,
        onSelect: () => onSelectPath(entry.relPath),
      },
      {
        id: "rename-note",
        label: "Rename / Move...",
        icon: <FilePenLine className="h-3.5 w-3.5" />,
        onSelect: () => openRenameDialog(entry.relPath),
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
        onSelect: () => setDeleteTarget(entry.relPath),
      },
    ];
  };

  const handleCreateNote = async (e: FormEvent) => {
    e.preventDefault();
    const rawName = newNoteName.trim();
    if (!rawName) return;
    const cleanName = rawName.toLowerCase().endsWith(".md")
      ? rawName
      : `${rawName}.md`;
    const relPath = `${newNoteFolder}/${cleanName}`;
    const stem = cleanName.replace(/\.md$/i, "");
    const starter = `---\nid: ${stem.toLowerCase()}\ntitle: ${stem}\ntype: ${
      newNoteFolder === "clusters" ? "cluster" : "knowledge"
    }\n---\n\n# ${stem}\n\nWrite your notes here. Link related notes with [[auth-schema]].\n`;

    try {
      await createVaultFile(relPath, starter);
      setSavedContents((prev) => ({ ...prev, [relPath]: starter }));
      setDrafts((prev) => ({ ...prev, [relPath]: starter }));
      setNewNoteName("");
      setNewNoteOpen(false);
      onSelectPath(relPath);
    } catch (err) {
      setStatusError(
        err instanceof Error ? err.message : "Failed to create note"
      );
    }
  };

  const handleCreateFolder = async (e: FormEvent) => {
    e.preventDefault();
    const clean = newFolderName.trim().replace(/^\/+|\/+$/g, "");
    if (!clean) return;
    try {
      await createVaultFolder(clean);
      setExpandedFolders((prev) => ({ ...prev, [clean]: true }));
      setNewFolderName("");
      setNewFolderOpen(false);
    } catch (err) {
      setStatusError(
        err instanceof Error ? err.message : "Failed to create folder"
      );
    }
  };

  const handleDropOnFolder = (
    e: DragEvent<HTMLButtonElement>,
    folderRelPath: string
  ) => {
    e.preventDefault();
    setDragOverFolder(null);
    const sourceRelPath = e.dataTransfer.getData("text/plain");
    if (!sourceRelPath) return;
    const fileName = sourceRelPath.split("/").pop();
    if (!fileName) return;
    const targetRelPath = `${folderRelPath}/${fileName}`;
    if (sourceRelPath !== targetRelPath) {
      void performRenameOrMove(sourceRelPath, targetRelPath);
    }
  };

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
              onDrop={(e) => handleDropOnFolder(e, entry.relPath)}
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
      const tabDirty =
        entry.relPath in drafts &&
        drafts[entry.relPath] !== savedContents[entry.relPath];
      return (
        <div
          key={entry.relPath}
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData("text/plain", entry.relPath);
            e.dataTransfer.effectAllowed = "move";
          }}
          onContextMenu={(e) =>
            fileMenu.openAtPoint(
              e,
              `Actions for ${entry.name}`,
              entry,
              buildFileContextMenu(entry)
            )
          }
          style={{ paddingLeft: `${22 + depth * 12}px` }}
          className={`group flex min-w-0 items-center justify-between gap-1 rounded-[6px] py-1 pr-1 text-[13px] transition-colors ${
            isActive
              ? "bg-hm-accent-tint text-hm-accent font-medium"
              : "text-hm-ink-muted hover:bg-hm-subtle hover:text-hm-ink"
          }`}
        >
          <button
            type="button"
            onClick={() => selectNoteFromDrawer(entry.relPath)}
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
              fileMenu.openForElement(
                e.currentTarget,
                `Actions for ${entry.name}`,
                entry,
                buildFileContextMenu(entry)
              );
            }}
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] text-hm-ink-muted hover:bg-hm-surface hover:text-hm-ink cursor-pointer"
          >
            <MoreHorizontal className="h-3.5 w-3.5" />
          </button>
        </div>
      );
    });
  };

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
            <section
              id="vault-files"
              aria-label="Vault files"
              style={compact ? undefined : { width: `${leftWidth}px` }}
              className={compact
                ? "absolute inset-y-0 left-0 z-20 flex w-[min(20rem,100%)] flex-col overflow-hidden border-r border-hm-border bg-hm-surface"
                : "flex h-full shrink-0 flex-col overflow-hidden bg-hm-surface"}
            >
              {compact && (
                <div className="flex shrink-0 items-center justify-between border-b border-hm-border px-3 py-2">
                  <h2 className="text-sm font-semibold">Vault files</h2>
                  <Button ref={drawerClose} size="icon" variant="ghost" aria-label="Close file explorer" onClick={closeDrawer}>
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
                        onClick={() => setLeftPaneTab(tab.id)}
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
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setNewNoteOpen(true)}
                    >
                      <FilePlus2 className="h-3.5 w-3.5" />
                      Note
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="New folder"
                      title="New folder"
                      onClick={() => setNewFolderOpen(true)}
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
                      onChange={(e) => setTreeFilter(e.target.value)}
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
                      onChange={(e) => setContentQuery(e.target.value)}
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
                          onClick={() => selectNoteFromDrawer(res.relPath)}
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
                                onClick={() => {
                                  selectNoteFromDrawer(res.relPath);
                                  setFocusLineRequest((prev) => ({
                                    line: m.line,
                                    seq: (prev?.seq ?? 0) + 1,
                                  }));
                                }}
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
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize file explorer"
              title="Drag to resize · Double-click to reset"
              onMouseDown={(e) => startResize("left", e.clientX)}
              onDoubleClick={() => setLeftWidth(244)}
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
          {/* Open Note Tabs Strip */}
          <div className="flex h-9 shrink-0 items-center gap-1 border-b border-hm-border bg-hm-subtle/60 px-2">
            <button
              type="button"
              onClick={(event) => {
                if (compact) {
                  drawerTrigger.current = event.currentTarget;
                  setDrawer("files");
                } else {
                  setDesktopFilesOpen((open) => !open);
                }
              }}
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
                const isTabDirty =
                  tabPath in drafts &&
                  drafts[tabPath] !== savedContents[tabPath];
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
                        onClick={() => closeTab(tabPath)}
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
                onClick={() => setNewNoteOpen(true)}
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
              onClick={() => {
                setQuickQuery("");
                setQuickActiveIdx(0);
                setQuickSwitcherOpen(true);
              }}
              aria-label="Quick Switcher"
              title="Quick Switcher (⌘K)"
              className="hidden h-6 shrink-0 items-center gap-1 rounded-[6px] border border-hm-border bg-hm-surface px-2 font-mono text-[11px] text-hm-ink-muted hover:text-hm-ink sm:inline-flex cursor-pointer"
            >
              <Command className="h-3 w-3" />
              <span>K</span>
            </button>
            <button
              type="button"
              onClick={(event) => {
                if (compact) {
                  drawerTrigger.current = event.currentTarget;
                  setDrawer("inspector");
                } else {
                  setDesktopInspectorOpen((open) => !open);
                }
              }}
              aria-expanded={rightPaneOpen}
              aria-controls={rightPaneOpen ? "vault-inspector" : undefined}
              aria-label={rightPaneOpen ? "Hide inspector pane" : "Show inspector pane"}
              title={rightPaneOpen ? "Hide inspector pane" : "Show inspector pane"}
              className="inline-flex lg:max-xl:hidden h-6 w-6 shrink-0 items-center justify-center rounded-[6px] text-hm-ink-muted hover:bg-hm-surface hover:text-hm-ink cursor-pointer"
            >
              <PanelRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Formatting & Action Toolbar */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-hm-border bg-hm-surface px-3 py-1.5">
            <div className="flex flex-wrap items-center gap-0.5">
              {(
                [
                  {
                    label: "H1",
                    title: "Heading 1",
                    icon: Heading1,
                    action: () => insertSnippet("# Heading"),
                  },
                  {
                    label: "H2",
                    title: "Heading 2",
                    icon: Heading2,
                    action: () => insertSnippet("## Section"),
                  },
                  {
                    label: "Bold",
                    title: "Bold (**text**)",
                    icon: Bold,
                    action: () => wrapSelection("**", "**", "bold"),
                  },
                  {
                    label: "Italic",
                    title: "Italic (*text*)",
                    icon: Italic,
                    action: () => wrapSelection("*", "*", "italic"),
                  },
                  {
                    label: "Code",
                    title: "Inline code",
                    icon: Code2,
                    action: () => wrapSelection("`", "`", "code"),
                  },
                  {
                    label: "Checklist",
                    title: "Insert task checklist",
                    icon: CheckSquare,
                    action: () => insertSnippet("- [ ] Next step"),
                  },
                  {
                    label: "Callout",
                    title: "Insert Obsidian callout",
                    icon: MessageSquareQuote,
                    action: () =>
                      insertSnippet("> [!NOTE]\n> Key implementation detail"),
                  },
                  {
                    label: "Table",
                    title: "Insert Markdown table",
                    icon: Table2,
                    action: () =>
                      insertSnippet(
                        "| Key | Value |\n| --- | --- |\n| Item | Detail |"
                      ),
                  },
                  {
                    label: "Attach Image",
                    title: "Upload or paste image (PNG, JPG, WebP, GIF)",
                    icon: ImagePlus,
                    action: () => imageInputRef.current?.click(),
                  },
                ] as const
              ).map((tool) => {
                const Icon = tool.icon;
                return (
                  <button
                    key={tool.label}
                    type="button"
                    aria-label={tool.label}
                    title={tool.title}
                    disabled={!activePath || editorMode === "preview"}
                    onClick={tool.action}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-hm-ink-muted hover:bg-hm-subtle hover:text-hm-ink disabled:opacity-40 cursor-pointer"
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </button>
                );
              })}
              <input
                ref={imageInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={handleFileInputChange}
                className="hidden"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-[6px] border border-hm-border bg-hm-subtle p-0.5">
                {(["edit", "split", "preview"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    hidden={compact && mode === "split"}
                    aria-pressed={editorMode === mode}
                    onClick={() => {
                      if (compact) {
                        if (mode !== "split") setCompactMode(mode);
                      } else {
                        setDesktopMode(mode);
                      }
                    }}
                    className={`rounded-[6px] px-2.5 py-0.5 text-[12px] font-medium capitalize transition-colors cursor-pointer ${
                      editorMode === mode
                        ? "bg-hm-surface text-hm-ink"
                        : "text-hm-ink-muted hover:text-hm-ink"
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>

              <DropdownSelect
                value=""
                onChange={insertWikilinkAtCursor}
                options={wikilinkOptions}
                ariaLabel="Insert wikilink"
                className="w-36"
              />

              <Button
                variant="primary"
                size="sm"
                disabled={!activePath || !isDirty || saving}
                onClick={() => void handleSave()}
              >
                <Save className="h-3.5 w-3.5" />
                {saving ? "Saving..." : "Save"}
              </Button>
            </div>
          </div>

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
                onClick={() => setStatusNotice(null)}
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
            <div className="p-5">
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
                    editorMode === "split"
                      ? { width: `${splitRatio}%` }
                      : undefined
                  }
                  className={`relative flex min-w-0 h-full flex-col overflow-hidden ${
                    editorMode === "edit" ? "flex-1" : "shrink-0"
                  }`}
                >
                  <VaultMarkdownEditor
                    value={content}
                    textareaRef={textareaRef}
                    onChange={handleEditorChange}
                    onPasteImage={(file) => void handleImageFileUpload(file)}
                    focusLineRequest={focusLineRequest}
                    onKeyDown={(e) => {
                      if (wikiSuggest && wikiSuggestions.length > 0) {
                        if (e.key === "ArrowDown") {
                          e.preventDefault();
                          setWikiSuggest((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  activeIdx:
                                    (prev.activeIdx + 1) %
                                    wikiSuggestions.length,
                                }
                              : null
                          );
                          return;
                        }
                        if (e.key === "ArrowUp") {
                          e.preventDefault();
                          setWikiSuggest((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  activeIdx:
                                    (prev.activeIdx -
                                      1 +
                                      wikiSuggestions.length) %
                                    wikiSuggestions.length,
                                }
                              : null
                          );
                          return;
                        }
                        if (e.key === "Enter" || e.key === "Tab") {
                          e.preventDefault();
                          const chosen =
                            wikiSuggestions[wikiSuggest.activeIdx] ??
                            wikiSuggestions[0];
                          if (chosen) applyWikiSuggestion(chosen.slug);
                          return;
                        }
                        if (e.key === "Escape") {
                          e.preventDefault();
                          setWikiSuggest(null);
                          return;
                        }
                      }
                      if (
                        (e.metaKey || e.ctrlKey) &&
                        e.key.toLowerCase() === "b"
                      ) {
                        e.preventDefault();
                        wrapSelection("**", "**", "bold");
                      } else if (
                        (e.metaKey || e.ctrlKey) &&
                        e.key.toLowerCase() === "i"
                      ) {
                        e.preventDefault();
                        wrapSelection("*", "*", "italic");
                      }
                    }}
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
                              applyWikiSuggestion(node.slug);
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
                  onMouseDown={(e) => startResize("split", e.clientX)}
                  onDoubleClick={() => setSplitRatio(50)}
                  className="w-1 shrink-0 cursor-col-resize bg-hm-border/80 transition-colors hover:bg-hm-accent"
                />
              )}

              {(editorMode === "preview" || editorMode === "split") && (
                <ScrollArea
                  viewportRef={previewContainerRef}
                  className="min-w-0 flex-1 h-full bg-hm-canvas"
                >
                  <div className="p-3 sm:p-5">
                  <div className="mx-auto max-w-[74ch] space-y-4">
                    {/* Obsidian-Style Collapsible YAML Properties Card */}
                    {properties.length > 0 && (
                      <div className="rounded-[8px] border border-hm-border bg-hm-surface overflow-hidden">
                        <button
                          type="button"
                          onClick={() => setPropertiesOpen((v) => !v)}
                          className="flex w-full items-center justify-between bg-hm-subtle/50 px-3.5 py-2 text-[12px] font-medium text-hm-ink-muted hover:text-hm-ink cursor-pointer"
                        >
                          <span>Properties ({properties.length})</span>
                          {propertiesOpen ? (
                            <ChevronDown className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" />
                          )}
                        </button>
                        {propertiesOpen && (
                          <dl className="divide-y divide-hm-border/70 px-3.5 py-1 text-[12px]">
                            {properties.map((prop) => (
                              <div
                                key={prop.key}
                                className="grid min-w-0 gap-1 py-1.5 sm:grid-cols-[minmax(5rem,120px)_minmax(0,1fr)] sm:gap-2"
                              >
                                <dt className="truncate font-mono text-[12px] text-hm-ink-muted">
                                  {prop.key}
                                </dt>
                                <dd className="min-w-0 flex flex-wrap gap-1.5">
                                  {Array.isArray(prop.value) ? (
                                    prop.value.map((item, idx) => {
                                      const wikilinkMatch =
                                        /^\[\[(.+)\]\]$/.exec(item);
                                      if (wikilinkMatch) {
                                        const slug = wikilinkMatch[1]!
                                          .replace(/\.md$/i, "")
                                          .toLowerCase();
                                        return (
                                          <button
                                            key={`${prop.key}-${idx}`}
                                            type="button"
                                            onClick={() => openBySlug(slug)}
                                            className="rounded bg-hm-cobalt-tint px-1.5 py-0.5 font-mono text-[11px] text-hm-cobalt hover:underline cursor-pointer"
                                          >
                                            [[{slug}]]
                                          </button>
                                        );
                                      }
                                      return (
                                        <span
                                          key={`${prop.key}-${idx}`}
                                          className="rounded bg-hm-subtle px-1.5 py-0.5 font-mono text-[11px] text-hm-ink"
                                        >
                                          {item}
                                        </span>
                                      );
                                    })
                                  ) : typeof prop.value === "string" &&
                                    /^\[\[(.+)\]\]$/.test(prop.value) ? (
                                    (() => {
                                      const slug = prop.value
                                        .slice(2, -2)
                                        .replace(/\.md$/i, "");
                                      return (
                                        <button
                                          type="button"
                                          onClick={() => openBySlug(slug)}
                                          className="rounded bg-hm-cobalt-tint px-1.5 py-0.5 font-mono text-[11px] text-hm-cobalt hover:underline cursor-pointer"
                                        >
                                          {prop.value}
                                        </button>
                                      );
                                    })()
                                  ) : (
                                    <span className="font-mono text-[12px] text-hm-ink break-words">
                                      {prop.value}
                                    </span>
                                  )}
                                </dd>
                              </div>
                            ))}
                          </dl>
                        )}
                      </div>
                    )}

                    <div className="rounded-[10px] border border-hm-border bg-hm-surface p-5">
                      <MarkdownView
                        markdown={content}
                        onSelectWikilink={openBySlug}
                        onToggleCheckbox={(idx) =>
                          setActiveContent((prev) =>
                            toggleMarkdownCheckbox(prev, idx)
                          )
                        }
                      />
                    </div>
                  </div>
                  </div>
                </ScrollArea>
              )}
            </div>
          )}

          {/* Editor status bar */}
          <footer className="flex min-h-7 shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-hm-border bg-hm-surface px-3 py-1 text-[12px] text-hm-ink-muted">
            <div className="flex min-w-0 items-center gap-3 font-mono">
              <span>{backlinkNodes.length} backlinks</span>
              <span>{outgoingNodes.length} outgoing</span>
              <span className="hidden sm:inline">
                {noteStats.words} words · {noteStats.chars} chars · ~
                {noteStats.readMinutes} min read
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-3">
              {taskIdFromPath && onOpenTaskOnBoard && (
                <button
                  type="button"
                  onClick={() => onOpenTaskOnBoard(taskIdFromPath)}
                  className="inline-flex items-center gap-1 font-medium text-hm-accent hover:underline cursor-pointer"
                >
                  <Kanban className="h-3 w-3" />
                  Inspect {taskIdFromPath}
                </button>
              )}
              <button
                type="button"
                onClick={() => setAutoSaveEnabled((v) => !v)}
                className="font-mono hover:text-hm-ink cursor-pointer"
              >
                Auto-save: {autoSaveEnabled ? "On" : "Off"}
              </button>
              <span className="font-mono">
                {saving
                  ? "Saving..."
                  : isDirty
                    ? "Unsaved (⌘S)"
                    : activePath
                      ? "Synced"
                      : "Ready"}
              </span>
            </div>
          </footer>
        </section>

        {/* Pane 3: Collapsible & Resizable Right Inspector (Outline · Links · Local Graph) */}
        {rightPaneOpen && (
          <>
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize inspector pane"
              title="Drag to resize · Double-click to reset"
              onMouseDown={(e) => startResize("right", e.clientX)}
              onDoubleClick={() => setRightWidth(264)}
              className="hidden w-1 shrink-0 cursor-col-resize bg-hm-border/80 transition-colors hover:bg-hm-accent xl:block"
            />
            <aside
              id="vault-inspector"
              aria-label="Note links and backlinks"
              style={compact ? undefined : { width: `${rightWidth}px` }}
              className={compact
                ? "absolute inset-y-0 right-0 z-20 flex w-[min(20rem,100%)] flex-col overflow-hidden border-l border-hm-border bg-hm-surface"
                : "hidden h-full shrink-0 flex-col overflow-hidden bg-hm-surface xl:flex"}
            >
              {compact && (
                <div className="flex shrink-0 items-center justify-between border-b border-hm-border px-3 py-2">
                  <h2 className="text-sm font-semibold">Note inspector</h2>
                  <Button ref={drawerClose} size="icon" variant="ghost" aria-label="Close inspector pane" onClick={closeDrawer}>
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
                        onClick={() => setRightPaneTab(tab.id)}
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
                          <button
                            key={h.id}
                            type="button"
                            onClick={() => jumpToHeading(h.id, h.line)}
                            style={{ paddingLeft: `${8 + (h.level - 1) * 10}px` }}
                            className="flex w-full min-w-0 items-center justify-between gap-2 rounded-[6px] py-1 pr-2 text-left text-[12px] text-hm-ink-muted hover:bg-hm-subtle hover:text-hm-ink cursor-pointer"
                          >
                            <span className="truncate">{h.text}</span>
                            <span className="shrink-0 font-mono text-[11px]">
                              L{h.line}
                            </span>
                          </button>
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
          </>
        )}
      </div>

      <ContextMenuSurface state={fileMenu.state} onClose={fileMenu.close} />

      {/* Quick Switcher (⌘K) */}
      <NativeDialog
        open={quickSwitcherOpen}
        onClose={() => setQuickSwitcherOpen(false)}
        title="Quick Switcher"
        footer={
          <div className="flex w-full items-center justify-between text-[12px] text-hm-ink-muted">
            <span className="font-mono">↑↓ Navigate · Enter Open/Create</span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setQuickSwitcherOpen(false)}
            >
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
              onChange={(e) => {
                setQuickQuery(e.target.value);
                setQuickActiveIdx(0);
              }}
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
                    onSelectPath(chosen.relPath);
                    setQuickSwitcherOpen(false);
                  } else if (quickQuery.trim()) {
                    setNewNoteName(quickQuery.trim());
                    setQuickSwitcherOpen(false);
                    setNewNoteOpen(true);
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
              <div className="rounded-[6px] border border-dashed border-hm-border p-4 text-center text-[13px] text-hm-ink-muted">
                No matching notes. Press{" "}
                <span className="font-mono font-semibold text-hm-ink">
                  Enter
                </span>{" "}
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
                  onClick={() => {
                    onSelectPath(node.relPath);
                    setQuickSwitcherOpen(false);
                  }}
                  className={`flex w-full items-center justify-between gap-3 rounded-[6px] px-3 py-2 text-left text-[13px] cursor-pointer ${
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

      {/* Rename / Move Note Dialog */}
      <NativeDialog
        open={Boolean(renameTarget)}
        onClose={() => setRenameTarget(null)}
        title="Rename or Move Note"
        onSubmit={(e) => void handleRenameSubmit(e)}
        footer={
          <>
            <Button variant="outline" onClick={() => setRenameTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Rename Note
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-[13px] text-hm-ink-muted">
            Renaming automatically updates matching{" "}
            <span className="font-mono text-hm-cobalt">[[wikilinks]]</span>{" "}
            across the vault.
          </p>
          <div className="grid grid-cols-[0.45fr_0.55fr] gap-3">
            <div>
              <span className="block text-[13px] font-medium text-hm-ink">
                Folder
              </span>
              <DropdownSelect
                value={renameFolder}
                onChange={setRenameFolder}
                options={folderOptions}
                ariaLabel="Destination folder"
                size="md"
                className="mt-1 w-full"
              />
            </div>
            <div>
              <label
                htmlFor="hm-rename-note-name"
                className="block text-[13px] font-medium text-hm-ink"
              >
                New Filename
              </label>
              <input
                id="hm-rename-note-name"
                type="text"
                autoFocus
                value={renameName}
                onChange={(e) => setRenameName(e.target.value)}
                className="mt-1 h-9 w-full rounded-[6px] border border-hm-border bg-hm-surface px-3 font-mono text-[13px] text-hm-ink"
              />
            </div>
          </div>
        </div>
      </NativeDialog>

      {/* Create Note Dialog */}
      <NativeDialog
        open={newNoteOpen}
        onClose={() => setNewNoteOpen(false)}
        title="New Markdown Note"
        onSubmit={(e) => void handleCreateNote(e)}
        footer={
          <>
            <Button variant="outline" onClick={() => setNewNoteOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Create Note
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-[0.45fr_0.55fr] gap-3">
          <div>
            <span className="block text-[13px] font-medium text-hm-ink">
              Folder
            </span>
            <DropdownSelect
              value={newNoteFolder}
              onChange={setNewNoteFolder}
              options={folderOptions}
              ariaLabel="Note folder"
              size="md"
              className="mt-1 w-full"
            />
          </div>
          <div>
            <label
              htmlFor="hm-new-note-name"
              className="block text-[13px] font-medium text-hm-ink"
            >
              Filename
            </label>
            <input
              id="hm-new-note-name"
              type="text"
              autoFocus
              value={newNoteName}
              onChange={(e) => setNewNoteName(e.target.value)}
              placeholder="api-rate-limit.md"
              className="mt-1 h-9 w-full rounded-[6px] border border-hm-border bg-hm-surface px-3 font-mono text-[13px] text-hm-ink"
            />
          </div>
        </div>
      </NativeDialog>

      {/* Create Folder Dialog */}
      <NativeDialog
        open={newFolderOpen}
        onClose={() => setNewFolderOpen(false)}
        title="New Vault Folder"
        onSubmit={(e) => void handleCreateFolder(e)}
        footer={
          <>
            <Button variant="outline" onClick={() => setNewFolderOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Create Folder
            </Button>
          </>
        }
      >
        <div>
          <label
            htmlFor="hm-new-folder-name"
            className="block text-[13px] font-medium text-hm-ink"
          >
            Folder Path
          </label>
          <input
            id="hm-new-folder-name"
            type="text"
            autoFocus
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            placeholder="architecture/rfc"
            className="mt-1 h-9 w-full rounded-[6px] border border-hm-border bg-hm-surface px-3 font-mono text-[13px] text-hm-ink"
          />
        </div>
      </NativeDialog>

      {/* Delete Confirmation Dialog */}
      <NativeDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete Markdown Note?"
        footer={
          <>
            <Button
              variant="outline"
              autoFocus
              onClick={() => setDeleteTarget(null)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={async () => {
                if (!deleteTarget) return;
                const toDelete = deleteTarget;
                setDeleteTarget(null);
                await deleteVaultFile(toDelete);
                closeTab(toDelete);
              }}
            >
              Delete
            </Button>
          </>
        }
      >
        <p className="text-[13px] text-hm-ink-muted">
          This will remove{" "}
          <span className="font-mono font-semibold text-hm-ink">
            {deleteTarget}
          </span>{" "}
          from the vault and update the knowledge graph.
        </p>
      </NativeDialog>
    </>
  );
}
