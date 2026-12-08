import type { ParsedWikilink, TaskFrontmatter } from "../types.js";

export function normalizeSlug(raw: string): string {
  return raw
    .trim()
    .replace(/^\.\//, "")
    .replace(/\\/g, "/")
    .replace(/\.md$/i, "")
    .toLowerCase();
}

function maskCodeSpans(markdown: string): string {
  // Mask fenced code blocks first (``` or ~~~)
  let masked = markdown.replace(
    /^([ \t]*)(`{3,}|~{3,})[^\n]*\n[\s\S]*?\n\1\2[ \t]*$/gm,
    (block) => block.replace(/[^\n]/g, " ")
  );

  // Mask inline code spans (`...`)
  masked = masked.replace(/`[^`\n]+`/g, (span) => " ".repeat(span.length));
  return masked;
}

/**
 * Extracts Obsidian `[[wikilinks]]`, `[[target|alias]]`, and `[[target#heading]]`
 * from Markdown while ignoring fenced code blocks and inline code spans.
 */
export function extractWikilinks(markdown: string): ParsedWikilink[] {
  const masked = maskCodeSpans(markdown);
  const results: ParsedWikilink[] = [];
  const regex = /\[\[([^[\]\r\n]+)\]\]/g;

  for (const match of masked.matchAll(regex)) {
    const inner = match[1]?.trim();
    if (!inner) continue;

    const matchIndex = match.index ?? 0;
    const raw = match[0];

    const pipeIdx = inner.indexOf("|");
    const targetAndHeading = (pipeIdx >= 0 ? inner.slice(0, pipeIdx) : inner).trim();
    const alias = pipeIdx >= 0 ? inner.slice(pipeIdx + 1).trim() : undefined;

    const hashIdx = targetAndHeading.indexOf("#");
    const target = (
      hashIdx >= 0 ? targetAndHeading.slice(0, hashIdx) : targetAndHeading
    ).trim();
    const heading =
      hashIdx >= 0 ? targetAndHeading.slice(hashIdx + 1).trim() : undefined;

    if (!target) continue;

    const snippetStart = Math.max(0, matchIndex - 45);
    const snippetEnd = Math.min(markdown.length, matchIndex + raw.length + 45);
    const contextSnippet = markdown
      .slice(snippetStart, snippetEnd)
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 120);

    results.push({
      raw,
      target,
      targetSlug: normalizeSlug(target),
      ...(heading ? { heading } : {}),
      ...(alias ? { alias } : {}),
      contextSnippet,
    });
  }

  return results;
}

function unwrapLinkValue(value: string): string {
  const trimmed = value.trim();
  const match = trimmed.match(/^\[\[([^[\]\r\n]+)\]\]$/);
  const inner = match?.[1] ?? trimmed;
  const targetOnly = inner.split("|")[0]?.split("#")[0] ?? inner;
  return normalizeSlug(targetOnly);
}

export function extractTaskFrontmatterEdges(frontmatter: TaskFrontmatter): Array<{
  targetSlug: string;
  edgeType: "cluster" | "depends_on" | "related_doc";
  raw: string;
}> {
  const edges: Array<{
    targetSlug: string;
    edgeType: "cluster" | "depends_on" | "related_doc";
    raw: string;
  }> = [];

  if (frontmatter.cluster && frontmatter.cluster.trim().length > 0) {
    const slug = unwrapLinkValue(frontmatter.cluster);
    if (slug) {
      edges.push({
        targetSlug: slug,
        edgeType: "cluster",
        raw: frontmatter.cluster,
      });
    }
  }

  for (const dep of frontmatter.depends_on) {
    const slug = unwrapLinkValue(dep);
    if (slug) {
      edges.push({
        targetSlug: slug,
        edgeType: "depends_on",
        raw: dep,
      });
    }
  }

  for (const doc of frontmatter.related_docs) {
    const slug = unwrapLinkValue(doc);
    if (slug) {
      edges.push({
        targetSlug: slug,
        edgeType: "related_doc",
        raw: doc,
      });
    }
  }

  return edges;
}
