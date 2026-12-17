import {
  useState,
  type Dispatch,
  type DragEvent,
  type FormEvent,
  type SetStateAction,
} from "react";
import { withMarkdownExtension } from "./vault-shared";

export interface UseVaultNoteActionsOptions {
  onSelectPath: (relPath: string) => void;
  createVaultFile: (relPath: string, content: string) => Promise<void>;
  deleteVaultFile: (relPath: string) => Promise<void>;
  createVaultFolder: (relPath: string) => Promise<void>;
  seedDocument: (relPath: string, text: string) => void;
  performRenameOrMove: (fromRelPath: string, toRelPath: string) => Promise<void>;
  closeTab: (relPath: string) => void;
  setStatusError: (message: string | null) => void;
  setExpandedFolders: Dispatch<SetStateAction<Record<string, boolean>>>;
}

/**
 * State and handlers behind the create-note, create-folder, rename/move and
 * delete dialogs, plus drag-and-drop moves onto folders in the file tree.
 */
export function useVaultNoteActions({
  onSelectPath,
  createVaultFile,
  deleteVaultFile,
  createVaultFolder,
  seedDocument,
  performRenameOrMove,
  closeTab,
  setStatusError,
  setExpandedFolders,
}: UseVaultNoteActionsOptions) {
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
    const toRelPath = `${renameFolder}/${withMarkdownExtension(rawName)}`;
    const fromRelPath = renameTarget;
    setRenameTarget(null);
    await performRenameOrMove(fromRelPath, toRelPath);
  };

  const handleCreateNote = async (e: FormEvent) => {
    e.preventDefault();
    const rawName = newNoteName.trim();
    if (!rawName) return;
    const cleanName = withMarkdownExtension(rawName);
    const relPath = `${newNoteFolder}/${cleanName}`;
    const stem = cleanName.replace(/\.md$/i, "");
    const starter = `---\nid: ${stem.toLowerCase()}\ntitle: ${stem}\ntype: ${
      newNoteFolder === "clusters" ? "cluster" : "knowledge"
    }\n---\n\n# ${stem}\n\nWrite your notes here. Link related notes with [[auth-schema]].\n`;

    try {
      await createVaultFile(relPath, starter);
      seedDocument(relPath, starter);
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

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const toDelete = deleteTarget;
    setDeleteTarget(null);
    await deleteVaultFile(toDelete);
    closeTab(toDelete);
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

  return {
    newNoteOpen,
    setNewNoteOpen,
    newNoteFolder,
    setNewNoteFolder,
    newNoteName,
    setNewNoteName,
    newFolderOpen,
    setNewFolderOpen,
    newFolderName,
    setNewFolderName,
    renameTarget,
    setRenameTarget,
    renameFolder,
    setRenameFolder,
    renameName,
    setRenameName,
    deleteTarget,
    setDeleteTarget,
    dragOverFolder,
    setDragOverFolder,
    openRenameDialog,
    handleRenameSubmit,
    handleCreateNote,
    handleCreateFolder,
    handleConfirmDelete,
    handleDropOnFolder,
  };
}
