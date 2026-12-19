/**
 * Task path scopes ("path locks").
 *
 * A task may declare in its frontmatter which parts of the repository it will
 * touch:
 *
 *   scope:
 *     - apps/web/**
 *     - packages/db/src/sqlite/adapter.ts
 *
 * While a scoped task is claimed / in_progress, no other task whose scope
 * overlaps may be claimed. Tasks without a scope are unrestricted and never
 * block (or get blocked by) anything, which keeps existing vaults working.
 *
 * Supported pattern syntax (repo-relative, forward slashes):
 *   - plain path        `apps/web` (a file, or a directory and everything under it)
 *   - `*`               any characters inside one path segment
 *   - `?`               one character inside one path segment
 *   - `**`              any number of path segments
 *
 * Overlap detection is deliberately conservative: when two globs *might*
 * match a common path we treat them as overlapping.
 */

const GLOB_CHARS = /[*?[\]{}]/;

export class TaskScopeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TaskScopeError";
  }
}

/** Normalizes a scope pattern to a canonical repo-relative form. */
export function normalizeScopePattern(raw: string): string {
  let p = raw.trim().replace(/\\/g, "/");
  while (p.startsWith("./")) p = p.slice(2);
  p = p.replace(/^\/+/, "").replace(/\/{2,}/g, "/");
  const segments = p.split("/").filter((s, i, arr) => s !== "." && !(s === "" && i === arr.length - 1));
  if (segments.some((s) => s === "..")) {
    throw new TaskScopeError(`Scope pattern must stay inside the repository: "${raw}"`);
  }
  const joined = segments.join("/");
  return joined === "" ? "**" : joined;
}

/**
 * Reads and normalizes the `scope` field from task frontmatter. Accepts a
 * string or an array of strings; anything else yields an empty scope.
 */
export function parseTaskScope(frontmatter: Record<string, unknown> | null | undefined): string[] {
  const raw = frontmatter?.scope;
  const list = typeof raw === "string" ? [raw] : Array.isArray(raw) ? raw : [];
  const out = new Set<string>();
  for (const entry of list) {
    if (typeof entry !== "string" || entry.trim() === "") continue;
    try {
      out.add(normalizeScopePattern(entry));
    } catch {
      // An invalid entry (e.g. "../x") is treated as the whole repo so a
      // malformed scope locks too much rather than too little.
      out.add("**");
    }
  }
  return [...out];
}

/** Validates user-supplied scope input (throws on invalid entries). */
export function normalizeTaskScope(scope: readonly string[] | undefined): string[] {
  const out = new Set<string>();
  for (const entry of scope ?? []) {
    if (typeof entry !== "string" || entry.trim() === "") continue;
    out.add(normalizeScopePattern(entry));
  }
  return [...out];
}

function isGlob(pattern: string): boolean {
  return GLOB_CHARS.test(pattern);
}

/** Leading literal segments of a pattern, before the first glob segment. */
function literalBase(pattern: string): string[] {
  const base: string[] = [];
  for (const seg of pattern.split("/")) {
    if (isGlob(seg)) break;
    base.push(seg);
  }
  return base;
}

function isSegmentPrefix(prefix: string[], full: string[]): boolean {
  if (prefix.length > full.length) return false;
  return prefix.every((seg, i) => seg === full[i]);
}

function globToRegExp(pattern: string): RegExp {
  let re = "";
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i]!;
    if (ch === "*") {
      if (pattern[i + 1] === "*") {
        const followedBySlash = pattern[i + 2] === "/";
        re += followedBySlash ? "(?:.*/)?" : ".*";
        i += followedBySlash ? 2 : 1;
      } else {
        re += "[^/]*";
      }
    } else if (ch === "?") {
      re += "[^/]";
    } else {
      re += ch.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    }
  }
  return new RegExp(`^${re}$`);
}

/** Does `glob` match `literal` itself, or any of its ancestor directories? */
function globCoversLiteral(glob: string, literal: string): boolean {
  const re = globToRegExp(glob);
  const segs = literal.split("/");
  for (let n = segs.length; n >= 1; n -= 1) {
    if (re.test(segs.slice(0, n).join("/"))) return true;
  }
  return false;
}

/** Can a glob match a descendant of this literal path? */
function literalCanContainGlobMatch(literal: string[], glob: string): boolean {
  const segments = glob.split("/");
  // Embedded double stars can span separators too. Reserve the subtree when
  // its prefix is compatible but segment-by-segment matching cannot decide.
  if (segments.some((segment) => segment !== "**" && segment.includes("**"))) {
    return true;
  }

  let positions = new Set([0]);
  for (const part of literal) {
    const next = new Set<number>();
    for (const start of positions) {
      let index = start;
      while (segments[index] === "**") {
        next.add(index); // Consume the segment and let ** match more.
        index += 1; // Or let ** match zero segments.
      }
      const pattern = segments[index];
      if (pattern !== undefined && globToRegExp(pattern).test(part)) {
        next.add(index + 1);
      }
    }
    if (next.size === 0) return false;
    positions = next;
  }
  return true;
}

/** True when two normalized patterns may refer to a common path. */
export function scopePatternsOverlap(a: string, b: string): boolean {
  if (a === b) return true;
  const aGlob = isGlob(a);
  const bGlob = isGlob(b);
  const aBase = literalBase(a);
  const bBase = literalBase(b);

  if (!aGlob && !bGlob) {
    // Plain paths: equal, or one is a directory containing the other.
    return isSegmentPrefix(aBase, bBase) || isSegmentPrefix(bBase, aBase);
  }
  if (aGlob && bGlob) {
    return isSegmentPrefix(aBase, bBase) || isSegmentPrefix(bBase, aBase);
  }
  const [glob, literal, globBase, litSegs] = aGlob
    ? [a, b, aBase, bBase]
    : [b, a, bBase, aBase];
  return (
    isSegmentPrefix(litSegs, globBase) ||
    globCoversLiteral(glob, literal) ||
    (isSegmentPrefix(globBase, litSegs) && literalCanContainGlobMatch(litSegs, glob))
  );
}

/** Returns the overlapping pairs between two scopes (empty when disjoint). */
export function findScopeOverlaps(
  a: readonly string[],
  b: readonly string[]
): Array<[string, string]> {
  const pairs: Array<[string, string]> = [];
  for (const pa of a) {
    for (const pb of b) {
      if (scopePatternsOverlap(pa, pb)) pairs.push([pa, pb]);
    }
  }
  return pairs;
}

export function scopesOverlap(a: readonly string[], b: readonly string[]): boolean {
  if (a.length === 0 || b.length === 0) return false;
  return findScopeOverlaps(a, b).length > 0;
}

/** True when `filePath` falls inside at least one pattern of `scope`. */
export function isPathInScope(filePath: string, scope: readonly string[]): boolean {
  if (scope.length === 0) return true;
  const target = normalizeScopePattern(filePath);
  return scope.some((pattern) =>
    isGlob(pattern)
      ? globCoversLiteral(pattern, target)
      : isSegmentPrefix(literalBase(pattern), target.split("/"))
  );
}

/** Files from `files` that fall outside `scope` (none when unscoped). */
export function findOutOfScopeFiles(
  files: readonly string[],
  scope: readonly string[]
): string[] {
  if (scope.length === 0) return [];
  return files.filter((f) => {
    try {
      return !isPathInScope(f, scope);
    } catch {
      return true;
    }
  });
}
