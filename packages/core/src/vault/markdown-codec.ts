import { createHash, randomUUID } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import yaml from "js-yaml";
import { extractWikilinks, normalizeSlug } from "../graph/wikilink-parser.js";
import {
  TaskFrontmatterSchema,
  type ParsedMarkdownDocument,
  type ParsedTaskDocument,
  type TaskFrontmatter,
} from "../types.js";
import { assertWithinVault, inferNodeType } from "./path-guard.js";

const KNOWN_TASK_KEYS = new Set([
  "id",
  "title",
  "status",
  "complexity",
  "preferred_model",
  "cluster",
  "depends_on",
  "related_docs",
  "assignee",
  "resolved_model",
  "evidence_required",
]);

export class MarkdownCodecError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MarkdownCodecError";
  }
}

export function computeContentHash(content: string): string {
  const normalized = content.replace(/\r\n/g, "\n");
  return createHash("sha256").update(normalized, "utf8").digest("hex");
}

export function splitFrontmatter(raw: string): {
  yamlRaw: string | null;
  body: string;
} {
  const normalized = raw.replace(/\r\n/g, "\n");
  if (!normalized.startsWith("---\n")) {
    return { yamlRaw: null, body: normalized };
  }

  const endMarkerIdx = normalized.indexOf("\n---", 4);
  if (endMarkerIdx === -1) {
    return { yamlRaw: null, body: normalized };
  }

  const afterMarkerIdx = endMarkerIdx + 4;
  const nextChar = normalized[afterMarkerIdx];
  if (nextChar !== undefined && nextChar !== "\n") {
    return { yamlRaw: null, body: normalized };
  }

  const yamlRaw = normalized.slice(4, endMarkerIdx);
  const bodyStart = nextChar === "\n" ? afterMarkerIdx + 1 : afterMarkerIdx;
  const body = normalized.slice(bodyStart).replace(/^\n+/, "");
  return { yamlRaw, body };
}

function parseSafeYamlObject(yamlRaw: string | null): Record<string, unknown> {
  if (!yamlRaw || yamlRaw.trim() === "") {
    return {};
  }

  let loaded: unknown;
  try {
    loaded = yaml.load(yamlRaw, { schema: yaml.JSON_SCHEMA });
  } catch (error) {
    throw new MarkdownCodecError(
      `Invalid YAML frontmatter: ${error instanceof Error ? error.message : String(error)}`
    );
  }

  if (loaded === null || loaded === undefined) {
    return {};
  }
  if (typeof loaded !== "object" || Array.isArray(loaded)) {
    throw new MarkdownCodecError("YAML frontmatter must be a key-value mapping");
  }

  return loaded as Record<string, unknown>;
}

function extractTitle(
  frontmatter: Record<string, unknown>,
  body: string,
  relPath: string
): string {
  if (typeof frontmatter.title === "string" && frontmatter.title.trim().length > 0) {
    return frontmatter.title.trim();
  }

  const h1Match = body.match(/^#\s+(.+)$/m);
  if (h1Match?.[1]) {
    return h1Match[1].trim();
  }

  const base = path.posix.basename(relPath.replace(/\\/g, "/"));
  return base.replace(/\.md$/i, "");
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function parseMarkdownDocument(
  raw: string,
  relPath: string
): ParsedMarkdownDocument {
  const { yamlRaw, body } = splitFrontmatter(raw);
  const frontmatter = parseSafeYamlObject(yamlRaw);
  const nodeType = inferNodeType(relPath);
  const baseName = path.posix.basename(relPath.replace(/\\/g, "/"));
  const slug =
    typeof frontmatter.id === "string" && frontmatter.id.trim().length > 0
      ? normalizeSlug(frontmatter.id)
      : normalizeSlug(baseName);

  return {
    relPath: relPath.replace(/\\/g, "/"),
    slug,
    nodeType,
    title: extractTitle(frontmatter, body, relPath),
    frontmatter,
    body,
    contentHash: computeContentHash(raw),
    wordCount: countWords(body),
    wikilinks: extractWikilinks(body),
  };
}

export function parseTaskDocument(
  raw: string,
  relPath: string
): ParsedTaskDocument {
  const doc = parseMarkdownDocument(raw, relPath);
  const parsed = TaskFrontmatterSchema.safeParse(doc.frontmatter);
  if (!parsed.success) {
    throw new MarkdownCodecError(
      `Invalid task frontmatter in "${relPath}": ${parsed.error.issues
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; ")}`
    );
  }

  const extraFrontmatter: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(doc.frontmatter)) {
    if (!KNOWN_TASK_KEYS.has(key)) {
      extraFrontmatter[key] = value;
    }
  }

  const task: TaskFrontmatter = parsed.data;
  return {
    ...doc,
    nodeType: "task",
    slug: normalizeSlug(task.id),
    title: task.title,
    task,
    extraFrontmatter,
  };
}

export function serializeMarkdownDocument(
  frontmatter: Record<string, unknown>,
  body: string
): string {
  const cleanFm: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(frontmatter)) {
    if (v !== undefined) {
      cleanFm[k] = v;
    }
  }

  const yamlText = yaml
    .dump(cleanFm, {
      schema: yaml.JSON_SCHEMA,
      lineWidth: -1,
      noRefs: true,
      sortKeys: false,
    })
    .trimEnd();

  const normalizedBody = body.replace(/\r\n/g, "\n").replace(/^\n+/, "");
  return `---\n${yamlText}\n---\n\n${normalizedBody}${normalizedBody.endsWith("\n") ? "" : "\n"}`;
}

/**
 * Inserts, appends to, or replaces a level-2 Markdown section (`## <heading>`).
 */
export function upsertMarkdownSection(
  body: string,
  heading: string,
  content: string,
  mode: "append" | "replace"
): string {
  const normalizedBody = body.replace(/\r\n/g, "\n");
  const lines = normalizedBody.split("\n");
  const targetLower = heading.trim().toLowerCase();

  let startIdx = -1;
  let endIdx = lines.length;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    const match = line.match(/^##\s+(.+?)\s*$/);
    if (!match?.[1]) continue;

    if (startIdx === -1) {
      const headingText = match[1].trim().toLowerCase();
      if (headingText === targetLower || headingText.startsWith(`${targetLower} (`)) {
        startIdx = i;
      }
    } else {
      endIdx = i;
      break;
    }
  }

  const cleanContent = content.replace(/\r\n/g, "\n").trim();

  if (startIdx === -1) {
    const base = normalizedBody.trimEnd();
    const prefix = base.length > 0 ? `${base}\n\n` : "";
    return `${prefix}## ${heading}\n${cleanContent}\n`;
  }

  const before = lines.slice(0, startIdx + 1);
  const existing = lines.slice(startIdx + 1, endIdx).join("\n").trim();
  const after = lines.slice(endIdx);

  const nextSectionBody =
    mode === "replace" || existing.length === 0
      ? cleanContent
      : `${existing}\n${cleanContent}`;

  const rebuilt = [
    ...before,
    nextSectionBody,
    ...(after.length > 0 ? ["", ...after] : []),
  ]
    .join("\n")
    .replace(/\n{3,}/g, "\n\n");

  return rebuilt.endsWith("\n") ? rebuilt : `${rebuilt}\n`;
}

/**
 * Writes a Markdown file atomically inside `vaultRoot` using a temp file in `.hivemark/.tmp`
 * followed by `fs.rename`, after verifying the target path stays within the vault.
 */
export async function writeVaultFileAtomic(
  vaultRoot: string,
  relPath: string,
  content: string
): Promise<{ absPath: string; contentHash: string }> {
  const absPath = await assertWithinVault(vaultRoot, relPath);
  const resolvedRoot = await assertWithinVault(vaultRoot, ".");
  const tmpDir = path.join(resolvedRoot, ".hivemark", ".tmp");

  await mkdir(path.dirname(absPath), { recursive: true });
  await mkdir(tmpDir, { recursive: true });

  const normalized = content.replace(/\r\n/g, "\n");
  const tmpFile = path.join(tmpDir, `${randomUUID()}.tmp`);

  try {
    await writeFile(tmpFile, normalized, "utf8");
    await rename(tmpFile, absPath);
  } catch (error) {
    await rm(tmpFile, { force: true }).catch(() => undefined);
    throw error;
  }

  return {
    absPath,
    contentHash: computeContentHash(normalized),
  };
}
