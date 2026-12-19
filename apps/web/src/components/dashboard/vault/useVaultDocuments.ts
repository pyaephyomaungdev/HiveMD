import { useCallback, useEffect, useMemo, useState } from "react";
import type { GraphNodeItem, VaultRenameResult } from "@/data/types";

const AUTO_SAVE_STORAGE_KEY = "hivemark.vaultAutoSave";

export interface UseVaultDocumentsOptions {
  nodes: GraphNodeItem[];
  selectedPath: string | null;
  onSelectPath: (relPath: string) => void;
  readVaultFile: (relPath: string) => Promise<string>;
  saveVaultFile: (relPath: string, content: string) => Promise<void>;
  renameVaultFile: (
    fromRelPath: string,
    toRelPath: string
  ) => Promise<VaultRenameResult>;
}

/**
 * Owns the open-note state of the vault editor: which note is active, the
 * open tabs, unsaved drafts versus saved content, loading, saving, auto-save
 * and rename/move bookkeeping.
 */
export function useVaultDocuments({
  nodes,
  selectedPath,
  onSelectPath,
  readVaultFile,
  saveVaultFile,
  renameVaultFile,
}: UseVaultDocumentsOptions) {
  const [autoSaveEnabled, setAutoSaveEnabled] = useState<boolean>(() => {
    try {
      const stored = window.localStorage.getItem(AUTO_SAVE_STORAGE_KEY);
      return stored === null ? true : stored === "true";
    } catch {
      return true;
    }
  });

  const [openTabs, setOpenTabs] = useState<string[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [savedContents, setSavedContents] = useState<Record<string, string>>(
    {}
  );
  const [loadingFile, setLoadingFile] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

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
        AUTO_SAVE_STORAGE_KEY,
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

  /** Seed a freshly created note so it opens without a reload round-trip. */
  const seedDocument = useCallback((relPath: string, text: string) => {
    setSavedContents((prev) => ({ ...prev, [relPath]: text }));
    setDrafts((prev) => ({ ...prev, [relPath]: text }));
  }, []);

  const closeTab = (relPath: string) => {
    const remaining = openTabs.filter((p) => p !== relPath);
    setOpenTabs(remaining);
    if (activePath === relPath) {
      onSelectPath(remaining[remaining.length - 1] ?? "");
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

  return {
    activePath,
    openTabs,
    drafts,
    savedContents,
    content,
    isDirty,
    loadingFile,
    saving,
    statusError,
    setStatusError,
    statusNotice,
    setStatusNotice,
    autoSaveEnabled,
    setAutoSaveEnabled,
    setActiveContent,
    handleSave,
    seedDocument,
    closeTab,
    performRenameOrMove,
  };
}
