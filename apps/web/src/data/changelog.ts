/**
 * Release notes shown on /changelog. Newest release first.
 *
 * Keep this in step with CHANGELOG.md. Wrap code,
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
    version: "unreleased",
    date: null,
    title: "One repository per vault",
    changes: [
      {
        kind: "fixed",
        text: "An agent only reaches the vault of the project it has open. A global MCP config no longer opens one project's vault everywhere, and every tool is refused when the project is unknown",
      },
      {
        kind: "fixed",
        text: "ZCode setup writes the config file ZCode reads and moves the old entry",
      },
      {
        kind: "fixed",
        text: "Commits are checked in the vault's own repository, not in the folder the MCP server started in. A wrong or unknown repository stops with a clear message",
      },
      {
        kind: "added",
        text: "`hivemd bind` sets the repository of a vault kept outside its project, such as `~/.hivemd/vault`. Those vaults need it once before tasks that require a commit can be claimed",
      },
      {
        kind: "changed",
        text: "`hivemd connect --scope project` writes the project's repository into its MCP config. Global configs still name only the vault",
      },
      {
        kind: "fixed",
        text: "Linked Git worktrees anywhere on disk resolve to their main repository",
      },
    ],
  },
  {
    version: "0.3.0",
    date: "2026-12-23",
    title: "Handoff verification, integration health and open-source readiness",
    changes: [
      {
        kind: "fixed",
        text: "Self-hosting with PostgreSQL: HiveMD creates its tables on first start, so a fresh `docker compose up` works",
      },
      {
        kind: "changed",
        text: "Environment variables are now named `HIVEMD_*`. The old `HIVEMARK_*` names still work and print a notice",
      },
      {
        kind: "changed",
        text: "The local server and the Cloudflare Worker share one list of MCP tools, so names, inputs and descriptions always match",
      },
      {
        kind: "fixed",
        text: "Updated `ws` and `hono` to versions without known vulnerabilities",
      },
      {
        kind: "added",
        text: "Task Inspector handoff packages collect scope, PR links, checkpoint context, test results, reported Git state and saved remote verification with its check time for the next agent",
      },
      {
        kind: "added",
        text: "Agents can save a timestamped remote checkpoint check with the local and Cloudflare `verify_remote_commit` MCP tool; saved checks are included in checkpoints returned by `get_task` and `resume_task`",
      },
      {
        kind: "added",
        text: "Send a background test push to the current device and track whether it is queued, retrying, or accepted by the push service",
      },
      {
        kind: "added",
        text: "Workspace administrators can check Cloudflare GitHub repository access, webhook and recovery settings, recent deliveries, and background push configuration from Notifications",
      },
      {
        kind: "added",
        text: "The Notifications menu includes an integration setup guide and a browser notification test, with clear limits on what configuration and the test verify",
      },
    ],
  },
  {
    version: "0.2.0",
    date: "2026-12-20",
    title: "Agent handoffs, review tracking and background notifications",
    changes: [
      {
        kind: "added",
        text: "Agents can save checkpoints with the local and Cloudflare `report_progress` MCP tool and use `resume_task` to claim the same task from a selected checkpoint",
      },
      {
        kind: "added",
        text: "The Task Inspector shows checkpoint history, Resume from checkpoint, and local Git commits and committed diffs. Cloud workspaces show Git metadata reported by the agent",
      },
      {
        kind: "added",
        text: "Agents can attach a GitHub PR with `link_task_pull_request`. The Task Inspector shows PR status, CI checks on the PR head, and changed files with links to the PR diff and recorded merge commit. Agents can read the same details with `get_task_pull_request`",
      },
      {
        kind: "added",
        text: "The Task Inspector shows recent task events. Agents can save decisions, references and blockers with `report_progress` and pass them to the next agent with `resume_task`",
      },
      {
        kind: "added",
        text: "The Task Inspector shows cross-machine resume readiness and a copyable instruction for the selected checkpoint",
      },
      {
        kind: "added",
        text: "Submitting a linked GitHub PR moves the task to Review. Board cards show CI, review and merge status while task completion follows the existing Evidence Gate",
      },
      {
        kind: "added",
        text: "The Task Inspector shows the last saved GitHub PR status, CI summary and last checked time when opened",
      },
      {
        kind: "added",
        text: "The Board's Needs attention filter shows expired leases, resumable checkpoints, CI failures and review requests. Resume available opens the copyable instruction in the Task Inspector",
      },
      {
        kind: "added",
        text: "Resume readiness can verify that a checkpoint commit is in its shared GitHub branch and distinguish missing branches, missing commits and repository access errors",
      },
      {
        kind: "added",
        text: "Cloudflare workspaces can optionally recover failed GitHub webhook deliveries using a repository-scoped webhook token",
      },
      {
        kind: "added",
        text: "Cloudflare workspaces support opt-in background Web Push with durable retries for lease expiry, failed CI and review requests",
      },
      {
        kind: "added",
        text: "Cloudflare workspaces can record signed GitHub webhook deliveries in linked task activity and load CI failure or review-request events in the notification inbox",
      },
      {
        kind: "added",
        text: "The browser notification inbox keeps recent alerts and read status on the current device",
      },
      {
        kind: "added",
        text: "Resume preflight summarizes remote verification, reported checkout state, the next step and test results with actions for unresolved items",
      },
      {
        kind: "added",
        text: "Optional browser notifications for expired leases, failed CI and requested reviews link to the task Inspector while the dashboard is open",
      },
      {
        kind: "added",
        text: "Share Vault note and heading links, and open note references directly from checkpoint history",
      },
      {
        kind: "added",
        text: "Task Inspector history records observed pull request, CI and review changes with the checked time and commit SHAs",
      },
      {
        kind: "added",
        text: "Dashboard tabs, task inspectors and resume instructions have shareable URLs with refresh and browser history support",
      },
      {
        kind: "changed",
        text: "Vault wikilinks open note headings and display aliases. Suggestions match note paths and prefer exact matches",
      },
      {
        kind: "changed",
        text: "Modal dialogs softly blur the workspace behind them",
      },
      {
        kind: "changed",
        text: "The MCP `get_task` tool includes recent checkpoints, and the local and Cloudflare `next-task` prompt guides agents through saving progress and resuming work",
      },
      {
        kind: "changed",
        text: "Landing, Docs, Legal and Changelog share a fixed header. The content scrollbar starts below it, and app scroll regions use shadcn `ScrollArea`",
      },
      {
        kind: "changed",
        text: "The public demo uses the same Try Demo label throughout. The landing page keeps the task handoff example, trims repeated explanations and drops the unverified 94% estimate",
      },
      {
        kind: "changed",
        text: "The CLI and source builds require Node.js 22.13.0 or later",
      },
      {
        kind: "fixed",
        text: "The mobile Board header grows to fit wrapped controls",
      },
      {
        kind: "fixed",
        text: "The Vault Markdown editor and line numbers fill the space between the toolbar and the status bar, even for short notes",
      },
      {
        kind: "fixed",
        text: "Overlapping task scopes are checked at claim time on SQLite, PostgreSQL and D1, including simultaneous claims and directory scopes that intersect wildcard patterns",
      },
      {
        kind: "fixed",
        text: "A failed worktree request releases the task lease so another agent can claim the task",
      },
      {
        kind: "fixed",
        text: "On narrow screens, Vault opens a full-width editor with a file drawer, the Board stacks columns with a status filter, and Docs keeps the Dashboard action visible",
      },
      {
        kind: "fixed",
        text: "Primary buttons have higher contrast in dark mode, and copy controls report success only after the clipboard write completes",
      },
      {
        kind: "fixed",
        text: "Dashboard integration coverage is split into shorter tests to reduce timeouts on cold runs",
      },
    ],
  },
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
