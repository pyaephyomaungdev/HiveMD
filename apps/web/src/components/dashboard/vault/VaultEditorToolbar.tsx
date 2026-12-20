import {
  Bold,
  CheckSquare,
  Code2,
  Heading1,
  Heading2,
  ImagePlus,
  Italic,
  MessageSquareQuote,
  Save,
  Table2,
} from "lucide-react";
import type { ChangeEvent, RefObject } from "react";
import { dashboardPath } from "@/lib/dashboard-route";
import { CopyButton } from "@/components/ui/copy-button";
import { Button } from "@/components/ui/button";
import {
  DropdownSelect,
  type DropdownOption,
} from "@/components/ui/dropdown-menu";
import type { EditorMode } from "./vault-shared";

export interface VaultEditorToolbarProps {
  activePath: string | null;
  editorMode: EditorMode;
  compact: boolean;
  onEditorModeChange: (mode: EditorMode) => void;
  insertSnippet: (snippet: string) => void;
  wrapSelection: (before: string, after: string, fallbackText: string) => void;
  imageInputRef: RefObject<HTMLInputElement | null>;
  onImageInputChange: (e: ChangeEvent<HTMLInputElement>) => void;
  wikilinkOptions: DropdownOption[];
  onInsertWikilink: (slug: string) => void;
  isDirty: boolean;
  saving: boolean;
  onSave: () => void;
}

/** Formatting buttons, edit/split/preview switch, wikilink picker and Save. */
export function VaultEditorToolbar({
  activePath,
  editorMode,
  compact,
  onEditorModeChange,
  insertSnippet,
  wrapSelection,
  imageInputRef,
  onImageInputChange,
  wikilinkOptions,
  onInsertWikilink,
  isDirty,
  saving,
  onSave,
}: VaultEditorToolbarProps) {
  const tools = [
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
      action: () => insertSnippet("> [!NOTE]\n> Key implementation detail"),
    },
    {
      label: "Table",
      title: "Insert Markdown table",
      icon: Table2,
      action: () =>
        insertSnippet("| Key | Value |\n| --- | --- |\n| Item | Detail |"),
    },
    {
      label: "Attach Image",
      title: "Upload or paste image (PNG, JPG, WebP, GIF)",
      icon: ImagePlus,
      action: () => imageInputRef.current?.click(),
    },
  ] as const;

  return (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-hm-border bg-hm-surface px-3 py-1.5">
      <div className="flex flex-wrap items-center gap-0.5">
        {tools.map((tool) => {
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
          onChange={onImageInputChange}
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
              onClick={() => onEditorModeChange(mode)}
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
          onChange={onInsertWikilink}
          options={wikilinkOptions}
          ariaLabel="Insert wikilink"
          className="w-36"
        />

        {activePath && <CopyButton text={window.location.origin + dashboardPath({ tab: "vault", note: activePath })} label="Copy note link" />}
        <Button
          variant="primary"
          size="sm"
          disabled={!activePath || !isDirty || saving}
          onClick={onSave}
        >
          <Save className="h-3.5 w-3.5" />
          {saving ? "Saving..." : "Save"}
        </Button>
      </div>
    </div>
  );
}
