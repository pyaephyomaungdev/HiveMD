import {
  useCallback,
  useMemo,
  useState,
  type KeyboardEvent,
  type RefObject,
} from "react";
import type { GraphNodeItem } from "@/data/types";
import type { WikiSuggestState } from "./vault-shared";

export interface UseVaultEditorActionsOptions {
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  content: string;
  setActiveContent: (updater: string | ((prev: string) => string)) => void;
  realNodes: GraphNodeItem[];
}

/**
 * Text-editing commands for the Markdown textarea: wrapping the selection,
 * inserting snippets and wikilinks, and the live [[wikilink]] autocomplete.
 */
export function useVaultEditorActions({
  textareaRef,
  content,
  setActiveContent,
  realNodes,
}: UseVaultEditorActionsOptions) {
  const [wikiSuggest, setWikiSuggest] = useState<WikiSuggestState | null>(
    null
  );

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
    [content, setActiveContent, textareaRef]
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
    [content, setActiveContent, textareaRef]
  );

  const wikiSuggestions = useMemo(() => {
    if (!wikiSuggest) return [];
    const q = wikiSuggest.query.trim().toLowerCase();
    return realNodes
      .map((node) => {
        const fields = [node.slug.toLowerCase(), node.title.toLowerCase(), node.relPath.toLowerCase()];
        const rank = fields.includes(q) ? 0 : fields.some((field) => field.startsWith(q)) ? 1
          : fields.some((field) => field.includes(q)) ? 2 : Infinity;
        return { node, rank };
      })
      .filter(({ rank }) => rank < Infinity)
      .sort((a, b) => a.rank - b.rank)
      .slice(0, 7)
      .map(({ node }) => node);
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
    const suffix = content.slice(cursorPos);
    const next = `${content.slice(0, wikiSuggest.startIdx)}${token}${suffix.replace(/^\]\]/, "")}`;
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
        !/[[\]\r\n#|]/.test(afterOpen) &&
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

  const handleEditorKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (wikiSuggest && wikiSuggestions.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setWikiSuggest((prev) =>
          prev
            ? {
                ...prev,
                activeIdx: (prev.activeIdx + 1) % wikiSuggestions.length,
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
                  (prev.activeIdx - 1 + wikiSuggestions.length) %
                  wikiSuggestions.length,
              }
            : null
        );
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        const chosen =
          wikiSuggestions[wikiSuggest.activeIdx] ?? wikiSuggestions[0];
        if (chosen) applyWikiSuggestion(chosen.slug);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setWikiSuggest(null);
        return;
      }
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "b") {
      e.preventDefault();
      wrapSelection("**", "**", "bold");
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "i") {
      e.preventDefault();
      wrapSelection("*", "*", "italic");
    }
  };

  return {
    wikiSuggest,
    wikiSuggestions,
    wrapSelection,
    insertSnippet,
    insertWikilinkAtCursor,
    applyWikiSuggestion,
    handleEditorChange,
    handleEditorKeyDown,
  };
}
