# Changelog

All notable changes to HiveMD. Versions follow [Semantic Versioning](https://semver.org).
The dashboard shows the same notes at `/changelog` (source: `apps/web/src/data/changelog.ts`).

## [Unreleased]

One repository per vault

- **Fixed one project's vault being readable from another.** A global MCP config opened the vault it names in every project. The server now asks which project is open, uses that project's vault, and refuses every tool, reads included, when it cannot tell.
- **Fixed commits being checked in the wrong repository.** HiveMD used the folder the MCP server started in, so evidence could be rejected for the right commit or accepted from another project.
- **Action needed** for a vault outside its project folder, such as `~/.hivemd/vault`, and for Grok and Antigravity: see [Upgrading from 0.3.0](docs/REPOSITORIES.md#upgrading-from-030). A vault that belongs to no repository now needs `--no-repo`.
- **Fixed ZCode setup.** `connect` wrote a file ZCode does not read. It now writes `mcp.servers` in ZCode's own config and moves the old entry.
- `connect` writes no local paths or tokens into config files tracked by Git. `--portable` does the same for new files.
- The MCP server exits when its client closes the connection.
- `hivemd connect --scope project` writes the project's repository into its MCP config. Global configs still name only the vault.
- Linked worktrees anywhere on disk resolve to their main repository, and a task's existing worktree is found from any of them.
- Optional `repository: owner/name` in the vault's `config.yaml` checks each teammate's checkout.

## [0.3.0] - 2026-12-23

### Open-source readiness

- **Fixed self-hosting with PostgreSQL:** HiveMD now creates its tables on first start. Before, a fresh `docker compose up` failed with `relation "workspaces" does not exist`.
- Environment variables are now named `HIVEMD_*`. The old `HIVEMARK_*` names still work and print a notice. See [Configuration](docs/CONFIGURATION.md).
- The dashboard's Socket.IO event is now `hivemd:event`. Custom clients that listen for `hivemark:event` must change.
- The local server and the Cloudflare Worker register MCP tools from one shared list, so names, inputs and descriptions always match.
- Pull requests are checked on Node.js 22 and 24 with a real PostgreSQL, and one shared test suite covers the SQLite, D1 and PostgreSQL storage.
- Pull requests also build the Docker image and start it on an empty database.
- npm releases can be published from GitHub Actions with provenance.
- Updated `ws` and `hono` to versions without known vulnerabilities.

### Handoff verification and integration health

- Review and copy a checkpoint handoff package with saved context, reported tests, Git state and timestamped remote verification. Agents can save a check using the `verify_remote_commit` MCP tool.
- Check Cloudflare repository access, webhook and recovery settings, received events and background push configuration in Notifications. The setup guide and browser notification test distinguish configured settings from verified delivery.
- Send a background test push to the current device and check queued, retrying, or push-service-accepted status.

## [0.2.0] - 2026-12-20

Agent Handoffs, Review Tracking & Background Notifications

- Resume preflight brings remote verification, reported checkout state, next steps and test results together in the Task Inspector.
- Record observed pull request, CI and review changes with commit SHAs in task history.
- Cloudflare workspaces can receive signed GitHub webhooks, save task events, and optionally recover failed webhook deliveries.
- Opt in to Cloudflare Web Push for lease expiry, failed CI and review requests. D1 stores delivery jobs and retries failed pushes while the dashboard is closed.
- Open checkpoint references directly in the Vault and share note or heading links. The Markdown editor fills the available height.
- The notification inbox shows device-local read status and Cloudflare webhook alerts.
- Hardened task scope locks on SQLite, PostgreSQL and Cloudflare D1 against simultaneous claims and directory scopes that intersect wildcard patterns.
- Failed worktree requests release the task lease so another agent can claim the task.
- Save progress against an active lease with `report_progress`, then use `resume_task` to claim the task with its checkpoint. The Task Inspector shows recent checkpoints, local Git commits and committed diffs. Cloud workspaces display Git metadata reported by the agent.
- The MCP `get_task` tool includes recent checkpoints, and the local and Cloudflare `next-task` prompt guides agents through saving progress and resuming work.
- Attach GitHub PRs with `link_task_pull_request`. The Task Inspector shows PR status, CI checks on the PR head, and changed files with links to the PR diff and recorded merge commit. Agents can fetch the same details with `get_task_pull_request`.
- Inspect recent task events and share decisions, references, and blockers through checkpoints saved with `report_progress` and loaded with `resume_task`.
- Submitting a linked GitHub PR moves the task to Review. Review cards show CI, review and merge status while task completion follows the existing Evidence Gate.
- The Task Inspector shows the saved PR status, CI summary, and last checked time when opened.
- Vault wikilinks open note headings and show aliases. Suggestions match note paths and prefer exact matches.
- Modal dialogs softly blur the workspace behind them.
- Verify a checkpoint against its shared GitHub branch in Resume readiness. HiveMD distinguishes a missing branch, missing commit, and missing repository access.
- Dashboard tabs and task inspectors have shareable URLs with refresh and browser history support.
- The Board's **Needs attention** filter shows expired leases, resumable checkpoints, CI failures and review requests. Use **Resume available** to open the checkpoint's copyable instruction.
- The Task Inspector shows cross-machine resume readiness and lets you copy an instruction for the selected checkpoint.
- The mobile Board header grows to fit wrapped controls.
- Landing, Docs, Legal and Changelog share a fixed header. The content scrollbar starts below it, and app scroll regions use shadcn `ScrollArea`.
- On narrow screens, Vault uses a full-width editor with a file drawer, the Board stacks columns with a status filter, and Docs keeps the Dashboard action visible.
- Improved dark-mode primary button contrast and corrected clipboard feedback. Copy controls report success after the clipboard write completes.
- Standardized the public demo label to **Try Demo**, trimmed repeated landing copy and removed the unverified 94% estimate.
- Raised the minimum Node.js version for the CLI and source builds to 22.13.0.
- Split dashboard integration coverage into shorter tests to reduce timeouts on cold runs.

## [0.1.12] - 2026-12-17

Path Locks, Task Worktrees & Safer Self-Update

- Added task `scope` path locks (local SQLite, Postgres, Cloudflare D1): overlapping tasks cannot be claimed in parallel, with race-safe back-off and `scopeConflicts` reasons.
- Added per-task git worktrees (`use_worktrees` / `claim_next_task({ worktree: true })`) on `hivemd/<task-id>` branches, cleaned up on completion.
- `complete_task` now flags commit files outside the task scope (`outOfScopeFiles`, `task.scope_violation` log).
- Dashboard: *Scope* field in Create Task and a Scope section in the Task Inspector.
- Added `get_task`, `renew_lease` and `recommend_model` MCP tools, locally and on the Cloudflare worker.
- Added a `/changelog` page and moved landing, docs, legal and dashboard type, spacing and labels onto one scale.
- Fixed self-update (`hivemd update` and the dashboard Update button) so it only updates HiveMD's own checkout, never the project it is managing.
- Fixed vault paths so they are normalized before the agent `tasks/` write guard runs.

## [0.1.11] - 2026-12-09

Live Dashboard Sync & Automatic Model Routing

- Added live dashboard sync over server-sent events and a one-click self-update.
- Added automatic model routing, auto-tier claims from the dashboard and the `/next-hivemd` workflow.
- Added an Example Demo banner for the public demo site (`VITE_DEMO_SITE`).
- Widened the Task Inspector panel and made audit log filters clearer, with prefix matching.
- Fixed the vault so it opens a real file instead of an empty selection.

## [0.1.10] - 2026-12-09

Codex, Gemini CLI & OpenCode Support + Dark Mode

- Added 1-click MCP auto-connect and Works-with branding for **Codex** (`~/.codex/config.toml` TOML), **Gemini CLI** (`~/.gemini/settings.json`), and **OpenCode** (`~/.config/opencode/opencode.json`).
- Added system-aware **Light / Dark Mode** (`ThemeToggle`, zero-FOUC `<meta name="color-scheme">`, and full theme-adaptive SVGs & graphs).
- Added `hivemd --version` / `-v`, centralized version resolution from root `package.json`, `pnpm install:global`, and `pnpm publish:npm`.
- Made Kanban cards clickable across the entire card surface, eliminated sample-data reload flash, and expanded Trust & Legal pages (`/security`, `/privacy`, `/terms`).

## [0.1.0] - 2026-12-08

Initial Open-Source Release

- Built-in standalone Markdown vault (`VaultView` + `VaultMarkdownEditor`) with multi-tab drafts, syntax highlighting, YAML Properties, callouts, interactive checklists, `⌘K` Quick Switcher, full-text search, drag-and-drop moves, rename with `[[wikilink]]` auto-update, image paste/upload (`assets/`), debounced auto-save, Outline TOC, and 1-hop Local Graph.
- Full shadcn/ui `ScrollArea` migration (`@radix-ui/react-scroll-area`) and Header / Scrollable Body / Footer modals across the dashboard.
- 11-tool MCP server (`stdio` + Streamable HTTP `/api/mcp`), `hivemark://vault/note/{slug}` resource template, and `next-task` prompt.
- Hybrid SQLite WAL (`node:sqlite`) + PostgreSQL (`FOR UPDATE SKIP LOCKED`) repository layer and Evidence Gate.

[Unreleased]: https://github.com/pyaephyomaungdev/HiveMD/compare/v0.3.0...main
[0.3.0]: https://github.com/pyaephyomaungdev/HiveMD/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/pyaephyomaungdev/HiveMD/compare/v0.1.12...v0.2.0
[0.1.12]: https://github.com/pyaephyomaungdev/HiveMD/compare/v0.1.10...v0.1.12
[0.1.11]: https://www.npmjs.com/package/hivemd/v/0.1.11
[0.1.10]: https://github.com/pyaephyomaungdev/HiveMD/releases/tag/v0.1.10
[0.1.0]: https://www.npmjs.com/package/hivemd/v/0.1.0
