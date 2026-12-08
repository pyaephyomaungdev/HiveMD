import {
  useEffect,
  useMemo,
  useRef,
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { ScrollArea } from "@/components/ui/scroll-area";

export interface VaultMarkdownEditorProps {
  value: string;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  onChange: (nextVal: string, cursorPos: number) => void;
  onKeyDown?: (e: KeyboardEvent<HTMLTextAreaElement>) => void;
  onPasteImage?: (file: File) => void;
  focusLineRequest?: { line: number; seq: number } | null;
}

const INLINE_TOKEN_RE =
  /(!\[\[[^[\]\r\n]+\]\]|!\[[^\]\r\n]*\]\([^)\r\n]+\)|\[\[[^[\]\r\n]+\]\]|`[^`\r\n]+`|\*\*[^*\r\n]+\*\*|\*[^*\r\n]+\*)/g;

function highlightInline(text: string, keyPrefix: string): ReactNode[] {
  const parts: ReactNode[] = [];
  let lastIndex = 0;
  INLINE_TOKEN_RE.lastIndex = 0;

  let match: RegExpExecArray | null;
  let tokenIdx = 0;
  while ((match = INLINE_TOKEN_RE.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0]!;
    let cls = "";
    if (token.startsWith("![[") || token.startsWith("![")) {
      cls = "hm-hl-img";
    } else if (token.startsWith("[[")) {
      cls = "hm-hl-wikilink";
    } else if (token.startsWith("`")) {
      cls = "hm-hl-code";
    } else if (token.startsWith("**")) {
      cls = "hm-hl-bold";
    } else if (token.startsWith("*")) {
      cls = "hm-hl-italic";
    }
    parts.push(
      <span key={`${keyPrefix}-${tokenIdx}`} className={cls}>
        {token}
      </span>
    );
    tokenIdx += 1;
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

function highlightMarkdownLines(markdown: string): ReactNode[] {
  const lines = markdown.split("\n");
  const rendered: ReactNode[] = [];
  let inFrontmatter = lines[0] === "---";
  let inCodeFence = false;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    const suffix = i < lines.length - 1 ? "\n" : "";

    if (inFrontmatter) {
      if (i > 0 && line.trim() === "---") {
        inFrontmatter = false;
      }
      rendered.push(
        <span key={i} className="hm-hl-fm">
          {line}
          {suffix}
        </span>
      );
      continue;
    }

    if (/^\s*```/.test(line)) {
      inCodeFence = !inCodeFence;
      rendered.push(
        <span key={i} className="hm-hl-code">
          {line}
          {suffix}
        </span>
      );
      continue;
    }

    if (inCodeFence) {
      rendered.push(
        <span key={i} className="hm-hl-code">
          {line}
          {suffix}
        </span>
      );
      continue;
    }

    if (/^#{1,3}\s+/.test(line)) {
      rendered.push(
        <span key={i} className="hm-hl-h">
          {highlightInline(line, `l${i}`)}
          {suffix}
        </span>
      );
      continue;
    }

    if (/^\s*>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/i.test(line)) {
      rendered.push(
        <span key={i} className="hm-hl-callout">
          {line}
          {suffix}
        </span>
      );
      continue;
    }

    const checkMatch = /^(\s*[-*+]\s+\[[ xX]\])(.*)$/.exec(line);
    if (checkMatch) {
      rendered.push(
        <span key={i}>
          <span className="hm-hl-check">{checkMatch[1]}</span>
          {highlightInline(checkMatch[2] ?? "", `l${i}`)}
          {suffix}
        </span>
      );
      continue;
    }

    rendered.push(
      <span key={i}>
        {highlightInline(line, `l${i}`)}
        {suffix}
      </span>
    );
  }

  return rendered;
}

export function VaultMarkdownEditor({
  value,
  textareaRef,
  onChange,
  onKeyDown,
  onPasteImage,
  focusLineRequest,
}: VaultMarkdownEditorProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const latestValueRef = useRef(value);
  latestValueRef.current = value;

  const lineCount = useMemo(
    () => Math.max(1, value.split("\n").length),
    [value]
  );

  const highlightedNodes = useMemo(
    () => highlightMarkdownLines(value),
    [value]
  );

  useEffect(() => {
    if (!focusLineRequest || !textareaRef.current) return;
    const ta = textareaRef.current;
    const lines = latestValueRef.current.split("\n");
    const targetLine = Math.max(1, Math.min(focusLineRequest.line, lines.length));
    const offset = lines
      .slice(0, targetLine - 1)
      .reduce((acc, l) => acc + l.length + 1, 0);
    ta.focus();
    ta.setSelectionRange(offset, offset + (lines[targetLine - 1]?.length ?? 0));
    const lineHeightPx = 21.45;
    if (viewportRef.current) {
      viewportRef.current.scrollTop = Math.max(0, (targetLine - 4) * lineHeightPx);
    }
  }, [focusLineRequest, textareaRef]);

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    if (!onPasteImage) return;
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (item.kind === "file" && item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          onPasteImage(file);
          return;
        }
      }
    }
  };

  return (
    <ScrollArea
      className="h-full w-full min-h-0 bg-hm-surface"
      viewportRef={viewportRef}
      viewportClassName="[&>div]:!min-h-full"
    >
      <div className="flex min-h-full w-full">
        {/* Line Numbers Gutter */}
        <div
          aria-hidden="true"
          className="w-10 shrink-0 select-none border-r border-hm-border/70 bg-hm-subtle/35 py-5 pr-2 text-right font-mono text-[11px] leading-[1.95] text-hm-ink-muted tabular-nums"
        >
          {Array.from({ length: lineCount }, (_, idx) => (
            <div key={idx + 1}>{idx + 1}</div>
          ))}
        </div>

        {/* Auto-growing CSS Grid: Highlight Backdrop + Transparent Textarea */}
        <div className="grid min-w-0 flex-1">
          <pre
            aria-hidden="true"
            className="hm-md-layer col-start-1 row-start-1 pointer-events-none m-0 min-h-full w-full p-5 text-hm-ink"
          >
            {highlightedNodes}
            {value.endsWith("\n") ? " " : ""}
          </pre>

          <textarea
            ref={textareaRef}
            aria-label="Markdown content editor"
            value={value}
            onChange={(e) =>
              onChange(
                e.target.value,
                e.target.selectionStart ?? e.target.value.length
              )
            }
            onKeyDown={onKeyDown}
            onPaste={handlePaste}
            spellCheck={false}
            className="hm-md-layer col-start-1 row-start-1 relative z-10 min-h-full w-full resize-none overflow-hidden bg-transparent p-5 text-transparent caret-hm-accent selection:bg-hm-accent-tint/70 focus:outline-none"
          />
        </div>
      </div>
    </ScrollArea>
  );
}
