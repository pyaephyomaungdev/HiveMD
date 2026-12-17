import type { FormEvent } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownSelect,
  type DropdownOption,
} from "@/components/ui/dropdown-menu";
import { NativeDialog } from "@/components/ui/native-dialog";

export interface RenameNoteDialogProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (e: FormEvent) => void;
  folder: string;
  onFolderChange: (folder: string) => void;
  name: string;
  onNameChange: (name: string) => void;
  folderOptions: DropdownOption[];
}

export function RenameNoteDialog({
  open,
  onClose,
  onSubmit,
  folder,
  onFolderChange,
  name,
  onNameChange,
  folderOptions,
}: RenameNoteDialogProps) {
  return (
    <NativeDialog
      open={open}
      onClose={onClose}
      title="Rename or Move Note"
      onSubmit={onSubmit}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary">
            Rename Note
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-[12.5px] text-hm-ink-muted">
          Renaming automatically updates matching{" "}
          <span className="font-mono text-hm-cobalt">[[wikilinks]]</span>{" "}
          across the vault.
        </p>
        <div className="grid grid-cols-[0.45fr_0.55fr] gap-3">
          <div>
            <span className="block text-[12.5px] font-medium text-hm-ink">
              Folder
            </span>
            <DropdownSelect
              value={folder}
              onChange={onFolderChange}
              options={folderOptions}
              ariaLabel="Destination folder"
              size="md"
              className="mt-1 w-full"
            />
          </div>
          <div>
            <label
              htmlFor="hm-rename-note-name"
              className="block text-[12.5px] font-medium text-hm-ink"
            >
              New Filename
            </label>
            <input
              id="hm-rename-note-name"
              type="text"
              autoFocus
              value={name}
              onChange={(e) => onNameChange(e.target.value)}
              className="mt-1 h-9 w-full rounded-[6px] border border-hm-border bg-hm-surface px-3 font-mono text-[12.5px] text-hm-ink"
            />
          </div>
        </div>
      </div>
    </NativeDialog>
  );
}

export interface NewNoteDialogProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (e: FormEvent) => void;
  folder: string;
  onFolderChange: (folder: string) => void;
  name: string;
  onNameChange: (name: string) => void;
  folderOptions: DropdownOption[];
}

export function NewNoteDialog({
  open,
  onClose,
  onSubmit,
  folder,
  onFolderChange,
  name,
  onNameChange,
  folderOptions,
}: NewNoteDialogProps) {
  return (
    <NativeDialog
      open={open}
      onClose={onClose}
      title="New Markdown Note"
      onSubmit={onSubmit}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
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
          <span className="block text-[12.5px] font-medium text-hm-ink">
            Folder
          </span>
          <DropdownSelect
            value={folder}
            onChange={onFolderChange}
            options={folderOptions}
            ariaLabel="Note folder"
            size="md"
            className="mt-1 w-full"
          />
        </div>
        <div>
          <label
            htmlFor="hm-new-note-name"
            className="block text-[12.5px] font-medium text-hm-ink"
          >
            Filename
          </label>
          <input
            id="hm-new-note-name"
            type="text"
            autoFocus
            value={name}
            onChange={(e) => onNameChange(e.target.value)}
            placeholder="api-rate-limit.md"
            className="mt-1 h-9 w-full rounded-[6px] border border-hm-border bg-hm-surface px-3 font-mono text-[12.5px] text-hm-ink"
          />
        </div>
      </div>
    </NativeDialog>
  );
}

export interface NewFolderDialogProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (e: FormEvent) => void;
  name: string;
  onNameChange: (name: string) => void;
}

export function NewFolderDialog({
  open,
  onClose,
  onSubmit,
  name,
  onNameChange,
}: NewFolderDialogProps) {
  return (
    <NativeDialog
      open={open}
      onClose={onClose}
      title="New Vault Folder"
      onSubmit={onSubmit}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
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
          className="block text-[12.5px] font-medium text-hm-ink"
        >
          Folder Path
        </label>
        <input
          id="hm-new-folder-name"
          type="text"
          autoFocus
          value={name}
          onChange={(e) => onNameChange(e.target.value)}
          placeholder="architecture/rfc"
          className="mt-1 h-9 w-full rounded-[6px] border border-hm-border bg-hm-surface px-3 font-mono text-[12.5px] text-hm-ink"
        />
      </div>
    </NativeDialog>
  );
}

export interface DeleteNoteDialogProps {
  target: string | null;
  onClose: () => void;
  onConfirm: () => void;
}

export function DeleteNoteDialog({
  target,
  onClose,
  onConfirm,
}: DeleteNoteDialogProps) {
  return (
    <NativeDialog
      open={Boolean(target)}
      onClose={onClose}
      title="Delete Markdown Note?"
      footer={
        <>
          <Button variant="outline" autoFocus onClick={onClose}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={onConfirm}>
            Delete
          </Button>
        </>
      }
    >
      <p className="text-[13px] text-hm-ink-muted">
        This will remove{" "}
        <span className="font-mono font-semibold text-hm-ink">{target}</span>{" "}
        from the vault and update the knowledge graph.
      </p>
    </NativeDialog>
  );
}
