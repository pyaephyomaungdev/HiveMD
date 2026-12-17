/**
 * Release notes shown on /changelog. Newest release first.
 *
 * Keep this in step with the Changelog section of README.md. Wrap code,
 * paths and tool names in backticks; the page renders them as inline code.
 */

export type ChangeKind = "added" | "changed" | "fixed";

export interface ChangelogChange {
  kind: ChangeKind;
  text: string;
}

export interface ChangelogRelease {
  /** Semver without the leading "v", or "unreleased" for work not yet versioned. */
  version: string;
  /** ISO date (YYYY-MM-DD) of the tag, or null when not tagged yet. */
  date: string | null;
  title: string;
  changes: ChangelogChange[];
}

export const CHANGE_KIND_LABEL: Record<ChangeKind, string> = {
  added: "Added",
  changed: "Changed",
  fixed: "Fixed",
};

export const CHANGELOG: ChangelogRelease[] = [
  {
    version: "0.1.12",
    date: "2026-12-17",
    title: "Path locks, task worktrees and safer self-update",
    changes: [
      {
        kind: "added",
        text: "Task `scope` path locks for local SQLite, Postgres and Cloudflare D1. Tasks whose scopes overlap are never claimed at the same time, and `claim_next_task` reports the reason in `scopeConflicts`",
      },
      {
        kind: "added",
        text: "Per-task git worktrees on `hivemd/<task-id>` branches, turned on with `use_worktrees` or `claim_next_task({ worktree: true })` and removed when the task completes clean",
      },
      {
        kind: "added",
        text: "`complete_task` flags commit files outside the task scope in `outOfScopeFiles` and logs `task.scope_violation`",
      },
      {
        kind: "added",
        text: "Scope field in Create Task and a Scope section in the Task Inspector",
      },
      {
        kind: "added",
        text: "`get_task`, `renew_lease` and `recommend_model` MCP tools, locally and on the Cloudflare worker",
      },
      {
        kind: "added",
        text: "This changelog page at `/changelog`",
      },
      {
        kind: "changed",
        text: "Landing, docs, legal and dashboard type, spacing and labels follow one scale",
      },
      {
        kind: "fixed",
        text: "`hivemd update` and the dashboard Update button only update HiveMD's own checkout, never the project it manages",
      },
      {
        kind: "fixed",
        text: "Vault paths are normalized before the agent `tasks/` write guard runs",
      },
    ],
  },
  {
    version: "0.1.11",
    date: "2026-12-09",
    title: "Live dashboard sync and automatic model routing",
    changes: [
      {
        kind: "added",
        text: "Live dashboard sync over server-sent events and a one-click self-update",
      },
      {
        kind: "added",
        text: "Automatic model routing, auto-tier claims from the dashboard and the `/next-hivemd` workflow",
      },
      {
        kind: "added",
        text: "Example Demo banner for the public demo site (`VITE_DEMO_SITE`)",
      },
      {
        kind: "changed",
        text: "Wider Task Inspector panel and clearer audit log filters with prefix matching",
      },
      {
        kind: "fixed",
        text: "The vault opens a real file instead of an empty selection",
      },
    ],
  },
  {
    version: "0.1.10",
    date: "2026-12-09",
    title: "Codex, Gemini CLI and OpenCode support, dark mode",
    changes: [
      {
        kind: "added",
        text: "One-click MCP connect for Codex (`~/.codex/config.toml`), Gemini CLI (`~/.gemini/settings.json`) and OpenCode (`~/.config/opencode/opencode.json`)",
      },
      {
        kind: "added",
        text: "Light and dark mode that follows the system, with a manual override",
      },
      {
        kind: "added",
        text: "`hivemd --version`, `pnpm install:global` and `pnpm publish:npm`",
      },
      {
        kind: "changed",
        text: "The whole Kanban card opens the Task Inspector, and the Security, Privacy and Terms pages cover more detail",
      },
      {
        kind: "fixed",
        text: "Sample data no longer flashes before the real vault loads",
      },
    ],
  },
  {
    version: "0.1.0",
    date: "2026-12-08",
    title: "First open-source release",
    changes: [
      {
        kind: "added",
        text: "Built-in Markdown vault with tabs, properties, callouts, checklists, `⌘K` quick switcher, full-text search, `[[wikilink]]` rename, image upload, outline and a local graph",
      },
      {
        kind: "added",
        text: "MCP server over `stdio` and Streamable HTTP (`/api/mcp`) with 11 tools, a note resource template and the `next-task` prompt",
      },
      {
        kind: "added",
        text: "SQLite WAL and PostgreSQL (`FOR UPDATE SKIP LOCKED`) repositories behind one Evidence Gate",
      },
    ],
  },
];

export function formatReleaseDate(date: string | null): string {
  if (!date) return "Not tagged yet";
  const parsed = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return date;
  return parsed.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

/** Splits text on backticks so `code` spans can render as inline code. */
export function splitInlineCode(text: string): Array<{ code: boolean; value: string }> {
  return text
    .split("`")
    .map((value, index) => ({ code: index % 2 === 1, value }))
    .filter((part) => part.value.length > 0);
}
