import type DOMPurifyType from "dompurify";
import { Marked } from "marked";
import { parseWikilinkTarget, sanitizeMarkdownUrl, slugifyHeading } from "@/lib/vault-markdown";

const ALLOWED_ELEMENTS = [
  "h1",
  "h2",
  "h3",
  "h4",
  "p",
  "ul",
  "ol",
  "li",
  "strong",
  "em",
  "del",
  "code",
  "pre",
  "blockquote",
  "div",
  "span",
  "table",
  "thead",
  "tbody",
  "tr",
  "th",
  "td",
  "input",
  "img",
  "a",
  "hr",
  "br",
];

const ALLOWED_ATTRIBUTES = [
  "href",
  "target",
  "rel",
  "class",
  "id",
  "type",
  "checked",
  "disabled",
  "src",
  "alt",
];

let domPurifyPromise: Promise<typeof DOMPurifyType> | null = null;

function loadDOMPurify() {
  domPurifyPromise ??= import("dompurify").then((mod) => mod.default);
  return domPurifyPromise;
}

/**
 * Safely inserts untrusted HTML using the native Sanitizer API (`setHTML`)
 * when available, lazily falling back to DOMPurify otherwise.
 */
export async function safeSetHTML(
  el: HTMLElement,
  rawHtml: string
): Promise<void> {
  const maybeSanitizerEl = el as HTMLElement & {
    setHTML?: (
      html: string,
      opts?: { sanitizer?: { elements: string[]; attributes: string[] } }
    ) => void;
  };

  if (
    "setHTML" in Element.prototype &&
    typeof maybeSanitizerEl.setHTML === "function"
  ) {
    maybeSanitizerEl.setHTML(rawHtml, {
      sanitizer: {
        elements: ALLOWED_ELEMENTS,
        attributes: ALLOWED_ATTRIBUTES,
      },
    });
    return;
  }

  const DOMPurify = await loadDOMPurify();
  el.innerHTML = DOMPurify.sanitize(rawHtml, {
    ALLOWED_TAGS: [...ALLOWED_ELEMENTS, "#text"],
    ALLOWED_ATTR: ALLOWED_ATTRIBUTES,
    ALLOW_ARIA_ATTR: false,
    ALLOW_DATA_ATTR: false,
    KEEP_CONTENT: false,
  });
}

function stripFrontmatterBlock(markdown: string): string {
  const normalized = markdown.replace(/\r\n/g, "\n");
  if (!normalized.startsWith("---\n")) return normalized;
  const endIdx = normalized.indexOf("\n---", 4);
  if (endIdx === -1) return normalized;
  return normalized.slice(endIdx + 4).replace(/^\n+/, "");
}

function transformOutsideCode(
  markdown: string,
  transform: (segment: string) => string
): string {
  // Preserve fenced code blocks (```...``` or ~~~...~~~) and inline code (`...`)
  const codePattern = /(^|\n)(```|~~~)[^\n]*\n[\s\S]*?\n\2[ \t]*(?=\n|$)|`[^`\r\n]+`/g;
  let result = "";
  let lastIndex = 0;
  for (const match of markdown.matchAll(codePattern)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      result += transform(markdown.slice(lastIndex, idx));
    }
    result += match[0];
    lastIndex = idx + match[0].length;
  }
  if (lastIndex < markdown.length) {
    result += transform(markdown.slice(lastIndex));
  }
  return result;
}

function replaceObsidianEmbeds(markdown: string): string {
  return transformOutsideCode(markdown, (seg) =>
    seg.replace(/!\[\[([^[\]\r\n]+)\]\]/g, (_full, inner: string) => {
      const target = inner.split("|")[0]?.trim() ?? "";
      const rel = target.startsWith("assets/") ? target : `assets/${target}`;
      const alt = rel.split("/").pop() ?? "image";
      return `![${alt}](/api/vault/asset?path=${encodeURIComponent(rel)})`;
    })
  );
}

const markdownParser = new Marked({
  extensions: [{
    name: "vaultWikilink",
    level: "inline",
    start(source) {
      return source.indexOf("[[");
    },
    tokenizer(source) {
      const match = /^\[\[([^[[\]\r\n]+)\]\]/.exec(source);
      if (!match) return;
      const { slug, heading, label } = parseWikilinkTarget(match[1]!);
      if (!slug && !heading) return;
      // Encode the two components separately to distinguish the heading separator from note names.
      const fragment = encodeURIComponent(slug) + (heading ? `#${encodeURIComponent(heading)}` : "");
      return { type: "vaultWikilink", raw: match[0], fragment, label };
    },
    renderer(token) {
      const label = String(token.label).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
      return `<a href="#node:${token.fragment}" class="hm-wikilink">${label}</a>`;
    },
  }],
});

function transformObsidianCalloutsAndHeadings(html: string): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, "text/html");

  let headingIdx = 0;
  doc.querySelectorAll("h1, h2, h3").forEach((heading) => {
    const slug = slugifyHeading(heading.textContent ?? "");
    heading.setAttribute("id", `hm-h-${slug}-${headingIdx}`);
    headingIdx += 1;
  });

  let cbIdx = 0;
  doc.querySelectorAll('input[type="checkbox"]').forEach((input) => {
    input.removeAttribute("disabled");
    input.classList.add("hm-task-checkbox");
    input.setAttribute("id", `hm-cb-${cbIdx}`);
    cbIdx += 1;
  });

  doc.querySelectorAll("img").forEach((img) => {
    const src = img.getAttribute("src") ?? "";
    const isVaultAsset = /^\/api\/vault\/asset\?path=/.test(src);
    const isSafeDataImage =
      /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(src);
    if (!isVaultAsset && !isSafeDataImage) {
      img.remove();
    }
  });

  doc.querySelectorAll("a").forEach((anchor) => {
    const rawHref = anchor.getAttribute("href") ?? "";
    const safeHref = sanitizeMarkdownUrl(rawHref);
    if (!safeHref) {
      anchor.removeAttribute("href");
      anchor.removeAttribute("target");
      anchor.removeAttribute("rel");
      return;
    }
    anchor.setAttribute("href", safeHref);
    if (safeHref.startsWith("https://") || safeHref.startsWith("http://")) {
      anchor.setAttribute("target", "_blank");
      anchor.setAttribute("rel", "noopener noreferrer");
    }
  });

  doc.querySelectorAll("blockquote").forEach((bq) => {
    const firstP = bq.querySelector("p");
    if (!firstP) return;
    const rawText = firstP.innerHTML;
    const calloutMatch = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/is.exec(
      rawText.trim()
    );
    if (!calloutMatch) return;
    const kind = calloutMatch[1]!.toLowerCase();
    const rest = calloutMatch[2] ?? "";
    const titleDiv = doc.createElement("div");
    titleDiv.className = "hm-callout-title";
    titleDiv.textContent = kind.toUpperCase();

    firstP.innerHTML = rest;
    if (!rest.trim()) {
      firstP.remove();
    }

    const wrapper = doc.createElement("div");
    wrapper.className = `hm-callout hm-callout-${kind}`;
    wrapper.appendChild(titleDiv);
    while (bq.firstChild) {
      wrapper.appendChild(bq.firstChild);
    }
    bq.replaceWith(wrapper);
  });

  return doc.body.innerHTML;
}

export async function renderSafeMarkdown(
  el: HTMLElement,
  markdown: string,
  isCancelled?: () => boolean
): Promise<void> {
  const body = stripFrontmatterBlock(markdown);
  const withEmbeds = replaceObsidianEmbeds(body);
  const renderedHtml = await markdownParser.parse(withEmbeds, { async: true });
  if (isCancelled?.()) return;
  const enhancedHtml = transformObsidianCalloutsAndHeadings(renderedHtml);
  if (isCancelled?.()) return;
  await safeSetHTML(el, enhancedHtml);
}
