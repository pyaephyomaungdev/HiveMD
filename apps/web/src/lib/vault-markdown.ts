export interface VaultProperty {
  key: string;
  value: string | string[];
}

export interface VaultHeading {
  level: 1 | 2 | 3;
  text: string;
  id: string;
  line: number;
}

export interface NoteStats {
  words: number;
  chars: number;
  lines: number;
  readMinutes: number;
}

export function parseWikilinkTarget(value: string) {
  const [destination = "", ...aliasParts] = value.split("|");
  const [target = "", ...headingParts] = destination.split("#");
  const slug = target.trim().replace(/\\/g, "/").replace(/^\.\//, "").replace(/\.md$/i, "").toLowerCase();
  const heading = headingParts.join("#").trim() || undefined;
  const alias = aliasParts.join("|").trim();
  return { slug, heading, label: alias || target.trim() || heading || "" };
}

export function slugifyHeading(text: string): string {
  const clean = text
    .toLowerCase()
    .replace(/[`*_[\]()]/g, "")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");
  return clean || "section";
}

/**
 * Sanitizes Markdown link URLs against javascript:, vbscript:, data:, file:,
 * control-character obfuscation, and protocol-relative // redirects.
 */
export function sanitizeMarkdownUrl(rawUrl: string): string | null {
  let cleaned = "";
  for (let i = 0; i < rawUrl.length; i += 1) {
    const code = rawUrl.charCodeAt(i);
    if (code <= 31 || code === 127) continue;
    cleaned += rawUrl[i];
  }
  const trimmed = cleaned.trim();
  if (!trimmed) return null;

  if (
    trimmed.startsWith("#") ||
    trimmed.startsWith("./") ||
    trimmed.startsWith("assets/") ||
    (trimmed.startsWith("/") && !trimmed.startsWith("//"))
  ) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol === "https:" ||
      parsed.protocol === "http:" ||
      parsed.protocol === "mailto:"
    ) {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

function unquoteYaml(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

export function parseFrontmatterProperties(markdown: string): {
  properties: VaultProperty[];
  body: string;
} {
  const normalized = markdown.replace(/\r\n/g, "\n");
  if (!normalized.startsWith("---\n")) {
    return { properties: [], body: normalized };
  }
  const endIdx = normalized.indexOf("\n---", 4);
  if (endIdx === -1) {
    return { properties: [], body: normalized };
  }

  const yamlBlock = normalized.slice(4, endIdx);
  const body = normalized.slice(endIdx + 4).replace(/^\n+/, "");
  const lines = yamlBlock.split("\n");
  const properties: VaultProperty[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const colonIdx = line.indexOf(":");
    if (colonIdx <= 0) continue;

    const key = line.slice(0, colonIdx).trim();
    const rest = line.slice(colonIdx + 1).replace(/\s+#.*$/, "").trim();

    if (rest.startsWith("[") && rest.endsWith("]")) {
      const inner = rest.slice(1, -1).trim();
      const items = inner
        ? inner.split(",").map((item) => unquoteYaml(item)).filter(Boolean)
        : [];
      properties.push({ key, value: items });
      continue;
    }

    if (!rest) {
      const listItems: string[] = [];
      let j = i + 1;
      while (j < lines.length) {
        const nextLine = lines[j] ?? "";
        const listMatch = /^\s*-\s+(.+)$/.exec(nextLine);
        if (!listMatch) break;
        listItems.push(unquoteYaml(listMatch[1] ?? ""));
        j += 1;
      }
      if (listItems.length > 0) {
        properties.push({ key, value: listItems });
        i = j - 1;
        continue;
      }
      properties.push({ key, value: "null" });
      continue;
    }

    properties.push({ key, value: unquoteYaml(rest) });
  }

  return { properties, body };
}

export function extractHeadings(markdown: string): VaultHeading[] {
  const normalized = markdown.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  const headings: VaultHeading[] = [];
  let inFrontmatter = lines[0] === "---";
  let inCodeFence = false;
  let headingCounter = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    if (inFrontmatter) {
      if (i > 0 && line.trim() === "---") {
        inFrontmatter = false;
      }
      continue;
    }
    if (/^\s*```/.test(line)) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (inCodeFence) continue;

    const match = /^(#{1,3})\s+(.+?)\s*#*\s*$/.exec(line);
    if (!match) continue;
    const level = match[1]!.length as 1 | 2 | 3;
    const text = match[2]!.trim();
    const id = `hm-h-${slugifyHeading(text)}-${headingCounter}`;
    headingCounter += 1;
    headings.push({
      level,
      text,
      id,
      line: i + 1,
    });
  }

  return headings;
}

export function computeNoteStats(markdown: string): NoteStats {
  const { body } = parseFrontmatterProperties(markdown);
  const trimmed = body.trim();
  const words = trimmed ? trimmed.split(/\s+/).length : 0;
  const chars = body.length;
  const lines = markdown ? markdown.split(/\r\n|\n/).length : 0;
  const readMinutes = Math.max(1, Math.ceil(words / 200));
  return { words, chars, lines, readMinutes };
}

export function toggleMarkdownCheckbox(
  markdown: string,
  targetIndex: number
): string {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  let inFrontmatter = lines[0] === "---";
  let inCodeFence = false;
  let currentIndex = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    if (inFrontmatter) {
      if (i > 0 && line.trim() === "---") {
        inFrontmatter = false;
      }
      continue;
    }
    if (/^\s*```/.test(line)) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (inCodeFence) continue;

    const match = /^(\s*[-*+]\s+\[)([ xX])(\]\s+.*)$/.exec(line);
    if (!match) continue;

    if (currentIndex === targetIndex) {
      const nextMark = match[2] === " " ? "x" : " ";
      lines[i] = `${match[1]}${nextMark}${match[3]}`;
      return lines.join("\n");
    }
    currentIndex += 1;
  }

  return markdown;
}
