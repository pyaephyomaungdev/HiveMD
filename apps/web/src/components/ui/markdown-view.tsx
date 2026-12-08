import { useEffect, useRef } from "react";
import { renderSafeMarkdown } from "@/lib/sanitize";

export interface MarkdownViewProps {
  markdown: string;
  onSelectWikilink?: (slug: string) => void;
  onToggleCheckbox?: (index: number) => void;
  className?: string;
}

export function MarkdownView({
  markdown,
  onSelectWikilink,
  onToggleCheckbox,
  className = "",
}: MarkdownViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let cancelled = false;
    void renderSafeMarkdown(el, markdown).then(() => {
      if (cancelled) return;
    });
    return () => {
      cancelled = true;
    };
  }, [markdown]);

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (
      target instanceof HTMLInputElement &&
      target.type === "checkbox" &&
      target.classList.contains("hm-task-checkbox")
    ) {
      const id = target.getAttribute("id") ?? "";
      const idx = Number(id.replace("hm-cb-", ""));
      if (Number.isInteger(idx) && onToggleCheckbox) {
        onToggleCheckbox(idx);
      }
      return;
    }

    const anchor = target?.closest("a.hm-wikilink") as HTMLAnchorElement | null;
    if (!anchor) return;
    const href = anchor.getAttribute("href") ?? "";
    if (!href.startsWith("#node:")) return;
    e.preventDefault();
    const slug = decodeURIComponent(href.slice("#node:".length));
    onSelectWikilink?.(slug);
  };

  return (
    <div
      ref={containerRef}
      onClick={handleClick}
      className={`hm-markdown ${className}`}
    />
  );
}
