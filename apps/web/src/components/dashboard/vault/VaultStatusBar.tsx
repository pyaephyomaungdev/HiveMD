import { Kanban } from "lucide-react";
import type { NoteStats } from "@/lib/vault-markdown";

export interface VaultStatusBarProps {
  backlinkCount: number;
  outgoingCount: number;
  noteStats: NoteStats;
  taskIdFromPath: string | null;
  onOpenTaskOnBoard?: (taskId: string) => void;
  autoSaveEnabled: boolean;
  onToggleAutoSave: () => void;
  saving: boolean;
  isDirty: boolean;
  activePath: string | null;
}

/** Editor footer: link counts, note stats, auto-save toggle and sync state. */
export function VaultStatusBar({
  backlinkCount,
  outgoingCount,
  noteStats,
  taskIdFromPath,
  onOpenTaskOnBoard,
  autoSaveEnabled,
  onToggleAutoSave,
  saving,
  isDirty,
  activePath,
}: VaultStatusBarProps) {
  return (
    <footer className="flex min-h-7 shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-hm-border bg-hm-surface px-3 py-1 text-[12px] text-hm-ink-muted">
      <div className="flex min-w-0 items-center gap-3 font-mono">
        <span>{backlinkCount} backlinks</span>
        <span>{outgoingCount} outgoing</span>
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
          onClick={onToggleAutoSave}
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
  );
}
