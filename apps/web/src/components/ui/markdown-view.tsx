import { useEffect, useRef, useState } from "react";
import { renderSafeMarkdown } from "@/lib/sanitize";
import { slugifyHeading } from "@/lib/vault-markdown";

export interface MarkdownViewProps {
  markdown: string;
  onSelectWikilink?: (slug: string, heading?: string) => void;
  onToggleCheckbox?: (index: number) => void;
  headingRequest?: { text: string; sequence: number };
  className?: string;
}

function revealHeading(container: HTMLElement, text: string): boolean {
  const headings = Array.from(container.querySelectorAll<HTMLElement>("h1, h2, h3, h4"));
  const normalized = text.trim().toLowerCase();
  const slug = slugifyHeading(text);
  const target = headings.find((heading) => heading.textContent?.trim().toLowerCase() === normalized)
    ?? (slug !== "section" ? headings.find((heading) => slugifyHeading(heading.textContent ?? "") === slug) : undefined);
  if (!target) return false;
  target.tabIndex = -1;
  target.focus({ preventScroll: true });
  target.scrollIntoView?.({ block: "start" });
  return true;
}

export function MarkdownView({
  markdown,
  onSelectWikilink,
  onToggleCheckbox,
  headingRequest,
  className = "",
}: MarkdownViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const renderedRequest = useRef<number | null>(null);
  const [missingHeading, setMissingHeading] = useState<string>();
  const requestText = headingRequest?.text;
  const requestSequence = headingRequest?.sequence;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let cancelled = false;
    void renderSafeMarkdown(el, markdown, () => cancelled).then(() => {
      if (cancelled) return;
      if (requestText && requestSequence !== undefined && renderedRequest.current !== requestSequence) {
        setMissingHeading(revealHeading(el, requestText) ? undefined : requestText);
        renderedRequest.current = requestSequence;
      } else {
        setMissingHeading(undefined);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [markdown, requestText, requestSequence]);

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

    const anchor = target?.closest("a.hm-wikilink");
    const href = anchor?.getAttribute("href") ?? "";
    if (!href.startsWith("#node:")) return;
    e.preventDefault();
    const [encodedSlug, encodedHeading] = href.slice("#node:".length).split("#", 2);
    let slug: string;
    let heading: string | undefined;
    try {
      slug = decodeURIComponent(encodedSlug ?? "");
      heading = encodedHeading ? decodeURIComponent(encodedHeading) : undefined;
    } catch {
      return;
    }

    if (!slug && heading && containerRef.current) {
      setMissingHeading(revealHeading(containerRef.current, heading) ? undefined : heading);
    } else if (slug) {
      onSelectWikilink?.(slug, heading);
    }
  };

  return (
    <>
      {missingHeading && <p role="status" className="mb-2 text-[12px] text-hm-amber-ink">Heading “{missingHeading}” was not found in this note.</p>}
      <div ref={containerRef} onClick={handleClick} className={`hm-markdown ${className}`} />
    </>
  );
}
