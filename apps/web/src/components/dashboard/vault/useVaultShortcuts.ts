import { useEffect } from "react";

export interface UseVaultShortcutsOptions {
  activePath: string | null;
  onSave: () => void | Promise<void>;
  onToggleQuickSwitcher: () => void;
  onCycleEditorMode: () => void;
}

/** Window shortcuts: ⌘/Ctrl+S save, ⌘/Ctrl+K quick switcher, ⌘/Ctrl+E cycle mode. */
export function useVaultShortcuts({
  activePath,
  onSave,
  onToggleQuickSwitcher,
  onCycleEditorMode,
}: UseVaultShortcutsOptions) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const key = e.key.toLowerCase();
      if (key === "s" && activePath) {
        e.preventDefault();
        void onSave();
      } else if (key === "k") {
        e.preventDefault();
        onToggleQuickSwitcher();
      } else if (key === "e") {
        e.preventDefault();
        onCycleEditorMode();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // The toggle/cycle callbacks only call state setters, so re-binding on
    // the save handler and active note is enough.
  }, [activePath, onSave]);
}
