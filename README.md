<div align="center">
  <img src="apps/web/public/favicon.svg" width="84" height="84" alt="HiveMD Logo" />
  <h1>HiveMD</h1>
  <p><strong>Built-in Markdown vault &amp; multi-agent MCP coordinator for coding teams.</strong></p>
  <p>Coordinate <strong>Antigravity</strong>, <strong>Claude Code</strong>, <strong>Cursor</strong>, <strong>ZCode</strong>, <strong>Codex</strong>, <strong>Gemini CLI</strong>, and <strong>OpenCode</strong> inside a single local-first Markdown workspace — featuring an Obsidian-grade Vault, Kanban Board, <code>[[wikilink]]</code> Graph, Atomic Task Locking, Model Auto-Tiering, and an Evidence Gate.</p>

  <p>
    <a href="#quickstart">Quickstart</a>
    ·
    <a href="#why-hivemd">Why HiveMD?</a>
    ·
    <a href="#architecture">Architecture</a>
    ·
    <a href="#mcp-server">MCP Server</a>
    ·
    <a href="#updates">Updates (OTA)</a>
    ·
    <a href="#security">Security</a>
    ·
    <a href="#support">Support</a>
  </p>

  <p>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-0F6B54?style=for-the-badge" alt="License: MIT" /></a>
    <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/Node.js-%3E%3D22.5.0-171614?style=for-the-badge&logo=node.js&logoColor=white" alt="Node.js >= 22.5.0" /></a>
    <a href="https://pnpm.io/"><img src="https://img.shields.io/badge/pnpm-10.12-F69220?style=for-the-badge&logo=pnpm&logoColor=white" alt="pnpm 10" /></a>
    <a href="https://www.typescriptlang.org/"><img src="https://img.shields.io/badge/TypeScript-5.9-1D4ED8?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript 5.9" /></a>
    <a href="https://modelcontextprotocol.io/"><img src="https://img.shields.io/badge/MCP-Stdio%20%2B%20Streamable%20HTTP-0F6B54?style=for-the-badge" alt="MCP Stdio + Streamable HTTP" /></a>
  </p>

  <p>
    <a href="https://github.com/sponsors/pyaephyomaungdev" target="_blank" rel="noopener noreferrer">
      <img src="https://img.shields.io/badge/Sponsor_on_GitHub-ea4aaa?style=for-the-badge&logo=github-sponsors&logoColor=white" alt="GitHub Sponsors" />
    </a>
    &nbsp;
    <a href="https://www.buymeacoffee.com/pyaephyomaa" target="_blank" rel="noopener noreferrer">
      <img src="https://img.shields.io/badge/Buy_Me_A_Coffee-FFDD00?style=for-the-badge&logo=buymeacoffee&logoColor=black" alt="Buy Me A Coffee" />
    </a>
  </p>
</div>

<p align="center">
  <img src="apps/web/public/og-image.svg" alt="HiveMD built-in Markdown vault and multi-agent MCP coordinator" width="100%" />
</p>

---

## <a id="quickstart"></a>Quickstart

### 1. Personal Use (Default — Zero Config, Offline SQLite WAL)

**No Cloudflare account, no Postgres, no `.env`, and no `git clone` required.** Initialize a clean local vault and connect your IDEs in 10 seconds via npm:

```bash
# 1. Install or update HiveMD (interactive wizard + clean ./.hivemd/vault + IDE MCP + /next-hivemd workflow)
npx -y hivemd@latest init

# 2. Launch the built-in Local Web Dashboard (Vault · Kanban · Graph) at http://localhost:4310/app
npx -y hivemd@latest web
```

To run the full **Local Web Dashboard + API** from source:

```bash
git clone https://github.com/pyaephyomaungdev/HiveMD.git
cd HiveMD
pnpm install && pnpm build
pnpm run setup   # interactive wizard + auto-links `hivemd` CLI
pnpm run dev     # launches Dashboard & API at http://hivemd.localhost:4310
```

- **Clean Default Vault (0 Sample Tasks):** Fresh setups start clean at `./.hivemd/vault` (no pre-filled demo tasks). `hivemd init` also generates `.hivemark/config.yaml` and `.hivemark/.gitignore` so local SQLite WAL files stay out of Git.
- **Local Web Dashboard, Docs & Trust Pages:** `http://hivemd.localhost:5173` (or `http://localhost:5173`) — `/` Overview, `/app` Workspace, `/docs` Interactive Docs, `/security`, `/privacy`, `/terms`
- **Local SQLite WAL Database:** Automatically created at `<vault>/.hivemark/hivemark.db` (`BEGIN IMMEDIATE` atomic task locking)
- **1-Click IDE Auto-Connect (`hivemd connect`):** Detects **Antigravity**, **Claude Code**, **Cursor**, **ZCode**, **Codex**, **Gemini CLI**, and **OpenCode**, backs up existing MCP configs (`.bak`), and merges the HiveMD MCP entry safely (also available inside **Dashboard → MCP & Keys**). Or paste manually:

```json
{
  "mcpServers": {
    "hivemd": {
      "command": "npx",
      "args": ["-y", "hivemd", "--vault", "/path/to/your-vault"]
    }
  }
}
```

Or connect via local Streamable HTTP (`http://127.0.0.1:4310/api/mcp` when running `pnpm run dev`, or standalone `node packages/mcp-server/dist/cli.js --http --port 4315 --vault ./my-vault`).

---

### 2. Team Mode (Opt-In — Free Cloudflare D1 or Self-Hosted Postgres)

Only needed when sharing a workspace across multiple teammates or remote machines. Pick any option below (or run `pnpm run setup` for the interactive wizard):

<p>
  <a href="https://deploy.workers.cloudflare.com/?url=https://github.com/pyaephyomaungdev/HiveMD" target="_blank" rel="noopener noreferrer">
    <img src="https://deploy.workers.cloudflare.com/button" alt="Deploy to Cloudflare" />
  </a>
</p>

| Mode | Cost | Vault `.md` Storage | Database & Atomic Locks | Setup Command |
| :--- | :--- | :--- | :--- | :--- |
| **Personal Local** *(Default)* | **\$0** | Local filesystem | Built-in `node:sqlite` WAL | `pnpm run setup:personal` |
| **Cloudflare Free Stack** | **\$0/mo** | Cloudflare D1 + R2 *(or D1 fallback)* | Cloudflare D1 (`UPDATE ... RETURNING`) | `pnpm run setup:cloudflare` |
| **Git Vault + Remote D1** | **\$0/mo** | Git-synced local folders | Remote Cloudflare D1 (`d1://...`) | `pnpm run setup -- --mode=d1-local` |
| **Self-Hosted Docker** | Server | Docker volume | PostgreSQL 16 (`FOR UPDATE SKIP LOCKED`) | `pnpm run setup -- --mode=postgres && docker compose up -d` |

See **[`docs/TEAM-SETUP.md`](docs/TEAM-SETUP.md)** for step-by-step Cloudflare D1, scoped token (`admin` / `agent` / `viewer`), Docker, and remote IDE `/api/mcp` instructions.

---

## <a id="why-hivemd"></a>Why HiveMD?

| Capability | Ad-hoc Agent Prompts | External Obsidian + Manual Sync | HiveMD (Open Source) |
| :--- | :--- | :--- | :--- |
| **Markdown Vault UX** | Plain files, no graph or preview | Requires external desktop app | **Built-in multi-tab Vault, split preview, YAML properties, `⌘K`, Outline, Local Graph** |
| **Multi-Agent Concurrency** | Agents overwrite the same task | No atomic lock coordination | **SQLite WAL `BEGIN IMMEDIATE` & Postgres `FOR UPDATE SKIP LOCKED`** |
| **Context Efficiency** | Full-repo scans burn tokens | Manual copy-paste of notes | **1-hop / 2-hop `[[wikilink]]` subgraph context (`get_graph_context`)** |
| **Model Cost Routing** | Hardcoded expensive models | Manual switching per IDE | **Zero-config 24h catalog sync across Tier 1 / 2 / 3 & 4 providers** |
| **Completion Integrity** | Agents self-report "done" | Trust-based checklists | **Evidence Gate verifies real `git` SHA & passing test summaries** |

---

## Core Features

- **Built-In Obsidian-Grade Markdown Vault:** Multi-tab editor with preserved unsaved drafts, syntax-highlighted editor + line numbers, live split preview, collapsible YAML Properties card, Obsidian callouts (`> [!NOTE]`, `[!TIP]`, `[!WARNING]`, `[!CAUTION]`), interactive `- [ ]` checklists, `[[wikilink]]` autocomplete, `⌘K` Quick Switcher, full-text content search, drag-and-drop folder moves, rename with automatic `[[wikilink]]` refactoring, image paste/upload (`assets/`), debounced auto-save, resizable panes, Outline TOC, and 1-hop Local Graph.
- **Zero-Config Local Database (`node:sqlite` WAL):** Uses Node's built-in `node:sqlite` (`DatabaseSync`) stored at `<vault>/.hivemark/hivemark.db`. Zero Docker or native C++ compilation needed.
- **Opt-In Team Sync (Cloudflare D1 / PostgreSQL + Scoped Tokens):** Deploy 100% free on **Cloudflare Workers + D1** (`apps/worker`), connect Git-backed local vaults to remote D1 (`DATABASE_URL=d1://...`), or self-host with PostgreSQL + Docker (`docker-compose.yml`), protected by SHA-256 hashed scoped tokens (`admin` / `agent` / `viewer`), `HttpOnly; SameSite=Strict` session cookies, or optional Clerk / Cloudflare Access JWTs.
- **Hardened Security Boundaries:** Verified against [`docs/SECURITY-AUDIT.md`](docs/SECURITY-AUDIT.md) — DNS-rebinding `Host` guards, fail-closed remote startup checks, binary image magic-byte verification, RBAC evidence-gate protection, sliding-window rate limiting, and audit log secret redaction.
- **Zero-Config Model Auto-Tiering:** Syncs OpenRouter / LiteLLM pricing (with bundled offline fallback) into **Tier 1 Low** (`<$1/1M`), **Tier 2 Medium** (`$1–$5/1M`), and **Tier 3 High** (`>$5/1M`) across Google, Anthropic, xAI, and Z.AI.
- **Path Locks + Per-Task Git Worktrees:** Declare `scope: [apps/web/**]` on a task and no second agent can claim a task touching the same paths while it is held. With `use_worktrees: true` (or `claim_next_task({ worktree: true })`) each claimed task gets its own checkout at `.hivemd/worktrees/TASK-xxx` on branch `hivemd/task-xxx`, so parallel agents never edit the same working tree. See [Parallel agents on one repo](#parallel-agents).
- **Evidence Gate + Auto-Unlock:** `complete_task` verifies Git commit SHAs via `git rev-parse --verify` and blocks placeholder test summaries before writing `## Evidence` and promoting dependent `backlog` tasks to `ready`.
- **System-Aware Light & Dark Mode:** Follows OS `prefers-color-scheme` by default with a zero-FOUC `color-scheme` override toggle across Overview, Dashboard, Docs, and Trust pages.
- **Safe Task Deletion & OTA Updates:** Delete tasks directly from the Dashboard Task Inspector (with active-claim warnings and soft-delete backup to `.hivemark/trash/`), and stay current with built-in `/api/system/version` update notifications, `hivemd --version`, and `hivemd update`.

---

## <a id="architecture"></a>Architecture

```mermaid
flowchart LR
  A1["Antigravity (google/gemini)"] -->|MCP| M["HiveMD MCP + Service"]
  A2["Claude Code (anthropic/claude)"] -->|MCP| M
  A3["Cursor (xai/grok)"] -->|MCP| M
  A4["ZCode (zai/glm)"] -->|MCP| M
  A5["Codex (openai/codex)"] -->|MCP| M
  A6["Gemini CLI (google/gemini)"] -->|MCP| M
  A7["OpenCode (opencode/multi)"] -->|MCP| M

  M -->|Read & Write| V["Built-in Vault (.md)"]
  M -->|Atomic Lock + Graph| DB["SQLite WAL / Cloudflare D1 / PostgreSQL"]
  M -->|WebSocket + REST| UI["Web Dashboard (Vault · Board · Graph)"]
```

### Monorepo Layout

```text
HiveMD/
├── apps/
│   ├── web/                  # React 19 + Vite 8.4 + Tailwind v4 + shadcn/ui ScrollArea
│   ├── api/                  # NestJS REST + Socket.IO + /api/mcp Streamable HTTP + RBAC
│   └── worker/               # Cloudflare Worker (D1 + R2 + Static Assets + Remote /api/mcp)
├── packages/
├── cli/                  # Standalone npm package bundler (build.mjs -> dist/)
├── core/                 # Wikilink parser, YAML codec, Auto-Tiering & Evidence Gate
├── db/                   # Hybrid SQLite WAL + Cloudflare D1 + PostgreSQL repositories
└── mcp-server/           # 11-tool MCP Server (hivemd CLI, stdio + HTTP) & chokidar sync
migrations/               # Cloudflare D1 SQL migrations
docs/                     # TEAM-SETUP.md & SECURITY-AUDIT.md
scripts/
├── setup.mjs             # Interactive Triple One-Click Setup Wizard
├── install-global.mjs    # One-command build, pack & global CLI sync (pnpm install:global)
└── hivemark-loop.sh      # Unattended CLI batch worker loop
├── .github/                  # Funding, PR template, and issue templates
├── CODE_OF_CONDUCT.md
├── CONTRIBUTING.md
├── SECURITY.md
└── LICENSE
```

---

## <a id="mcp-server"></a>MCP Server Reference

HiveMD exposes **18 MCP tools** and the `next-task` workflow prompt over **Stdio** and **Streamable HTTP**.

| Kind | Name | Purpose |
| :--- | :--- | :--- |
| Tool | `claim_next_task` | Atomically claim the highest-priority `ready` task matching model tier & optional cluster, skipping tasks whose `scope` is locked; `worktree: true` returns an isolated git worktree |
| Tool | `list_tasks` | List tasks (after reaping expired 30-min leases) filtered by status, tier, cluster, or assignee |
| Tool | `get_graph_context` | Fetch 1-hop or 2-hop `[[wikilink]]` cluster, dependencies, and architecture notes |
| Tool | `create_task` | Create a new `tasks/TASK-xxx.md` card and sync graph edges; optional `scope` (paths/globs) acts as a path lock |
| Tool | `handoff_task` | Release lock, append handoff notes, and optionally adjust complexity tier |
| Tool | `get_task` | Read a task's fields, Markdown source, recent checkpoints, and linked pull requests |
| Tool | `renew_lease` | Heartbeat: extend the lease on a task you hold so it is not reaped mid-work |
| Tool | `report_progress` | Save a checkpoint with a stage, summary, next step, optional test results, Git metadata, and shared decisions, references, and blockers. Pass the current claim's `task.claimedAt` as `claimed_at`. |
| Tool | `resume_task` | Claim a specific task and return the saved checkpoint. Pass a `checkpoint_id` to select an older entry. Confirm the previous agent has stopped before reusing a local worktree. |
| Tool | `link_task_pull_request` | Attach an open GitHub PR and hand the task off to Review using the active claim's `claimed_at`. Use `move_to_review: false` for a reference link. |
| Tool | `get_task_pull_request` | Read status, CI on the PR head, and changed files for a linked pull request. Get its link ID from `get_task`. |
| Tool | `recommend_model` | Recommend the model for a task or complexity and whether your current model may claim it (read-only) |
| Tool | `release_task_lock` | Release an active lock back to `ready` and clear Markdown assignee |
| Tool | `complete_task` | Verify Git commit + test output via Evidence Gate, fill `## Evidence`, and unlock dependents |
| Tool | `list_vault_tree` | List folders and `.md` notes inside the built-in vault |
| Tool | `search_vault_notes` | Full-text search across all Markdown note contents, titles, and paths |
| Tool | `read_vault_note` | Read any note by relative path or slug |
| Tool | `write_vault_note` | Write docs under `knowledge/` or `clusters/` (direct writes to `tasks/` are blocked) |
| Resource | `hivemark://board/summary` | Live task counts and board snapshot |
| Resource | `hivemark://models/catalog` | Synced model pricing and Tier 1/2/3 classifications |
| Resource | `hivemark://vault/note/{slug}` | Dynamic resource template to read any vault note by slug |
| Prompt | `next-task` | Guided `/next-hivemd` workflow prompt for IDE agents |

### Task handoff and GitHub history

Use `report_progress` after milestones and before handing off. Put decisions, vault note or repository paths, and blockers in its optional `context` object. Keep longer cross-task decisions in vault notes and use `get_graph_context` to find linked material. The Task Inspector shows recent HiveMD events and structured checkpoints. Agent sessions outside HiveMD are captured through these reports.

For a cross-machine handoff, include `git.commit_sha`, `git.dirty: false` and `git.published_branch` in `report_progress` after verifying the branch in the shared repository contains the checkpoint commit. In the Task Inspector, **Resume readiness** shows whether the agent reported a fetchable commit or the original checkout is still needed. Copy the selected checkpoint's resume instruction and use it with the same HiveMD workspace. Confirm the previous agent has stopped before reusing its worktree.

**Verify remote commit** checks whether the selected checkpoint commit is still in the shared GitHub branch. On a local setup it uses the configured GitHub repository or the project's GitHub `origin`. Set `HIVEMD_GITHUB_REPOSITORY=owner/repo` on Cloudflare or to select a different shared repository. Private repositories need a read-only `HIVEMD_GITHUB_TOKEN` with Contents access. Verification checks HiveMD's access to GitHub. The next agent uses its own Git credentials to fetch the branch.

Dashboard links can be refreshed or shared. Use `/app` for the Board, `/app/vault`, `/app/graph`, `/app/agents`, and `/app/models` for other tabs, and `/app/tasks/TASK-001` to open a task in the Inspector. Append `?resume=1` to open its resume instructions.

After opening a PR for a task, call `link_task_pull_request` with the current lease. HiveMD links the PR, moves the task to **Review**, and releases the lease. Provide optional handoff `notes`. Use `move_to_review: false` to attach a reference and continue working.

Review cards show the latest linked PR's status, CI on the PR head, and GitHub review activity. Approval recorded means an approval exists for that head. GitHub branch protections and HiveMD's existing completion rules still apply. Merging a PR leaves the task in Review until it is completed through the workspace's Evidence Gate.

The Inspector shows the last saved GitHub status, CI summary and check time when opened. **Load GitHub details** shows individual checks and files with links to the full diffs. For merged PRs, HiveMD also shows the GitHub-recorded merge commit and its files. A rebase can land several commits, so the PR's complete file list is shown separately.

Public GitHub repositories work in standalone, Nest and Cloudflare. For a private repository, set `HIVEMD_GITHUB_REPOSITORY=owner/repo` and `HIVEMD_GITHUB_TOKEN` on the backend. Use a fine-grained token scoped to that repository with read access to Pull requests, Contents, Checks, and Commit statuses. For a Cloudflare Worker, configure the token as a Worker secret. Users can still open saved links directly on GitHub when HiveMD has no repository credentials.

A checkpoint's **Handoff package** gathers the task scope and linked PRs alongside the checkpoint summary, next step, decisions, references, blockers, changed files and reported tests. **Verify remote commit** saves a GitHub branch check and its time to the workspace; the same check is returned with the checkpoint by `get_task` and `resume_task`. Agents can run `verify_remote_commit` themselves. This verifies what HiveMD could access at that moment, not the next agent's credentials or current checkout. Recheck before editing. Agents can report test run times using `tests[].ran_at` and checkout observation time using `git.observed_at`; missing times remain unknown. Local Git inspection records its observation time automatically.

### Background notifications on Cloudflare

Open **Notifications → Integration health & setup** as a workspace administrator to check repository access, webhook and recovery configuration, the most recent received webhook, and background push configuration. The panel includes setup steps and a browser notification test. Configuration status only confirms the settings are present; it does not prove GitHub delivery or background push is working. Send a real GitHub event for a linked PR and check the task timeline and inbox to verify the complete flow. The browser test requires the page to be open and does not test background push. Local server webhook and background push support is not available yet.

The Cloudflare Worker can deliver selected lease-expiry, CI-failure and review-request alerts while the dashboard is closed. Set `HIVEMD_GITHUB_REPOSITORY` to `owner/repo` and set `HIVEMD_GITHUB_WEBHOOK_SECRET` as a Worker secret. Configure a GitHub webhook pointing to `https://YOUR-HOST/api/webhooks/github` with that secret and subscribe to pull request, pull request review, check run, check suite and status events.

Generate a VAPID key pair using `npx web-push generate-vapid-keys --json`. Configure the public key as `HIVEMD_VAPID_PUBLIC_KEY`, the private key as the Worker secret `HIVEMD_VAPID_PRIVATE_KEY`, and a contact such as `mailto:admin@example.com` as `HIVEMD_VAPID_SUBJECT`. Never commit the private key. Deploy the Worker with the cron trigger in `wrangler.jsonc` enabled.

In the dashboard, select alert types under **Notifications** and choose **Enable background notifications** on each browser. Use **Send test push** to queue a test for that device; the status shows queued, retrying, or accepted by the push service. You can close and reopen the dashboard to check it. Acceptance does not prove that the browser displayed the notification. The Worker queues matching events in D1 and checks the queue every minute. Failed delivery attempts retry with backoff; an expired push subscription is removed. Delivery is at least once, so a retry after a lost acknowledgement can repeat a notification. The browser needs permission for notifications and the workspace server must remain available. Local server webhooks and background delivery are not yet supported.

GitHub does not automatically retry failed webhook deliveries. To enable scheduled recovery, set `HIVEMD_GITHUB_WEBHOOK_ID` to the repository webhook ID and configure `HIVEMD_GITHUB_WEBHOOK_TOKEN` as a Worker secret using a fine-grained token scoped to that repository with Webhooks read and write permission. The Worker scans delivery history and requests redelivery with backoff, stopping after the signed event is recorded. GitHub permits redelivery of deliveries from the last three days. Without these settings, failed GitHub deliveries can be redelivered from GitHub's webhook delivery history.

### <a id="parallel-agents"></a>Parallel Agents on One Repo (Path Locks & Worktrees)

Task locks stop two agents from taking the **same task**; path locks and worktrees stop them from editing the **same files**.

**1. Path locks (`scope`).** List the files or folders a task will change, in its frontmatter, the `create_task` tool, or the Dashboard's *Create Task* dialog:

```yaml
---
id: TASK-051
title: Redesign login form
scope:
  - apps/web/src/pages/LoginPage.tsx
  - apps/web/src/i18n/**
---
```

While TASK-051 is `claimed` or `in_progress`, `claim_next_task` skips any other task whose scope overlaps (for example `apps/web/src/i18n/my.json`) and reports why in `scopeConflicts`. Patterns are repo-relative: a plain path covers a file or a whole folder, `*` matches within one segment, `**` matches any depth. Tasks without a `scope` are never blocked. Two agents racing for overlapping tasks are resolved deterministically: the later claim backs off. Locks hold on SQLite, Postgres and Cloudflare D1 alike.

On `complete_task`, files the evidence commit changed outside the scope are reported in `outOfScopeFiles` and flagged in `## Evidence` (a warning, not a block).

**2. Worktrees.** Turn them on for every claim in the vault config, `.hivemd/vault/.hivemark/config.yaml`:

```yaml
use_worktrees: true
```

or per claim with `claim_next_task({ worktree: true })`. The result includes `worktree.path` (`.hivemd/worktrees/TASK-051`) and `worktree.branch` (`hivemd/task-051`). The agent works and commits there; `complete_task` removes the clean checkout but keeps the branch for you to merge (`git merge hivemd/task-051`). A worktree with uncommitted changes is never deleted. Worktrees need a local git repository, so the Cloudflare Worker supports path locks only.

### Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `HIVEMARK_VAULT_PATH` | `./.hivemd/vault` | Root directory of the Markdown vault |
| `HIVEMARK_REPO_ROOT` | `HIVEMARK_VAULT_PATH` | Git repository root used by the Evidence Gate |
| `HIVEMARK_API_PORT` | `4310` | NestJS API / WebSocket / `/api/mcp` port (also accepts `PORT` or `HIVEMARK_PORT`) |
| `HIVEMARK_API_HOST` | `127.0.0.1` | API bind host (also accepts `HIVEMARK_HOST`) |
| `DATABASE_URL` | *(unset -> SQLite WAL)* | PostgreSQL (`postgres://...`) or Cloudflare D1 (`d1://...`) URL for team mode |
| `AUTH_MODE` | `local` | `local`, `token`, `clerk`, or `cloudflare_access` |
| `HIVEMARK_ADMIN_TOKEN` | *(unset)* | Admin Bearer token (>=32 chars) required for `AUTH_MODE=token` |
| `CLERK_SECRET_KEY` | *(unset)* | Clerk backend secret key when `AUTH_MODE=clerk` |
| `HIVEMARK_AGENT_API_TOKEN` | *(unset)* | Static Bearer token for headless agents & `/api/mcp` |
| `HIVEMARK_CORS_ORIGINS` | `http://localhost:5173,...` | Allowed browser origins for REST & WebSockets |
| `HIVEMARK_UPDATE_REPO` | *(unset)* | Optional `owner/repo` fallback for GitHub Releases OTA update checks |

---

## <a id="updates"></a>Updating HiveMD (OTA & Self-Update)

You **never need to re-clone** HiveMD to update, and your `.hivemd/vault/` Markdown files and SQLite/Postgres/D1 data are always preserved.

- **In-App Update Notification:** The Web Dashboard checks `GET /api/system/version` (cached 24h, offline-safe) and displays an **`Update vX.Y.Z`** pill in the sidebar footer whenever a newer release is available.

| Install Method | How to Update |
| :--- | :--- |
| **Global npm CLI** | Run `npm install -g hivemd@latest` or `hivemd update` (`hivemd --version` to verify) |
| **npx (No Global Install)** | Run `npx -y hivemd@latest init` (refreshes IDE MCP & `/next-hivemd` workflows, preserves your vault) |
| **Local Git Clone** | Run `hivemd update` (pulls, builds, and syncs the global `hivemd` binary) or `pnpm install:global` to build & install local edits globally |
| **Docker (Team Mode)** | Run `docker compose pull && docker compose up -d` |
| **Cloudflare Worker (Team)** | **Automatic OTA** — pushing a `v*.*.*` tag triggers `.github/workflows/release.yml` to deploy Workers, GHCR Docker, and npm; just refresh the browser |

---

## Changelog

The dashboard also serves these notes at `/changelog` (source: `apps/web/src/data/changelog.ts`).

<details open>
<summary><strong>[Unreleased] — Handoff Verification & Integration Health</strong></summary>

* Review and copy a checkpoint handoff package with saved context, reported tests, Git state and timestamped remote verification. Agents can save a check using the `verify_remote_commit` MCP tool.
* Check Cloudflare repository access, webhook and recovery settings, received events and background push configuration in Notifications. The setup guide and browser notification test distinguish configured settings from verified delivery.
* Send a background test push to the current device and check queued, retrying, or push-service-accepted status.

</details>

<details open>
<summary><strong>[0.2.0] - 2026-12-20 — Agent Handoffs, Review Tracking & Background Notifications</strong></summary>

* Resume preflight brings remote verification, reported checkout state, next steps and test results together in the Task Inspector.
* Record observed pull request, CI and review changes with commit SHAs in task history.
* Cloudflare workspaces can receive signed GitHub webhooks, save task events, and optionally recover failed webhook deliveries.
* Opt in to Cloudflare Web Push for lease expiry, failed CI and review requests. D1 stores delivery jobs and retries failed pushes while the dashboard is closed.
* Open checkpoint references directly in the Vault and share note or heading links. The Markdown editor fills the available height.
* The notification inbox shows device-local read status and Cloudflare webhook alerts.
* Hardened task scope locks on SQLite, PostgreSQL and Cloudflare D1 against simultaneous claims and directory scopes that intersect wildcard patterns.
* Failed worktree requests release the task lease so another agent can claim the task.
* Save progress against an active lease with `report_progress`, then use `resume_task` to claim the task with its checkpoint. The Task Inspector shows recent checkpoints, local Git commits and committed diffs. Cloud workspaces display Git metadata reported by the agent.
* The MCP `get_task` tool includes recent checkpoints, and the local and Cloudflare `next-task` prompt guides agents through saving progress and resuming work.
* Attach GitHub PRs with `link_task_pull_request`. The Task Inspector shows PR status, CI checks on the PR head, and changed files with links to the PR diff and recorded merge commit. Agents can fetch the same details with `get_task_pull_request`.
* Inspect recent task events and share decisions, references, and blockers through checkpoints saved with `report_progress` and loaded with `resume_task`.
* Submitting a linked GitHub PR moves the task to Review. Review cards show CI, review and merge status while task completion follows the existing Evidence Gate.
* The Task Inspector shows the saved PR status, CI summary, and last checked time when opened.
* Vault wikilinks open note headings and show aliases. Suggestions match note paths and prefer exact matches.
* Modal dialogs softly blur the workspace behind them.
* Verify a checkpoint against its shared GitHub branch in Resume readiness. HiveMD distinguishes a missing branch, missing commit, and missing repository access.
* Dashboard tabs and task inspectors have shareable URLs with refresh and browser history support.
* The Board's **Needs attention** filter shows expired leases, resumable checkpoints, CI failures and review requests. Use **Resume available** to open the checkpoint's copyable instruction.
* The Task Inspector shows cross-machine resume readiness and lets you copy an instruction for the selected checkpoint.
* The mobile Board header grows to fit wrapped controls.
* Landing, Docs, Legal and Changelog share a fixed header. The content scrollbar starts below it, and app scroll regions use shadcn `ScrollArea`.
* On narrow screens, Vault uses a full-width editor with a file drawer, the Board stacks columns with a status filter, and Docs keeps the Dashboard action visible.
* Improved dark-mode primary button contrast and corrected clipboard feedback. Copy controls report success after the clipboard write completes.
* Standardized the public demo label to **Try Demo**, trimmed repeated landing copy and removed the unverified 94% estimate.
* Raised the minimum Node.js version for the CLI and source builds to 22.13.0.
* Split dashboard integration coverage into shorter tests to reduce timeouts on cold runs.

</details>

<details>
<summary><strong>[0.1.12] - 2026-12-17 — Path Locks, Task Worktrees & Safer Self-Update</strong></summary>

* Added task `scope` path locks (local SQLite, Postgres, Cloudflare D1): overlapping tasks cannot be claimed in parallel, with race-safe back-off and `scopeConflicts` reasons.
* Added per-task git worktrees (`use_worktrees` / `claim_next_task({ worktree: true })`) on `hivemd/<task-id>` branches, cleaned up on completion.
* `complete_task` now flags commit files outside the task scope (`outOfScopeFiles`, `task.scope_violation` log).
* Dashboard: *Scope* field in Create Task and a Scope section in the Task Inspector.
* Added `get_task`, `renew_lease` and `recommend_model` MCP tools, locally and on the Cloudflare worker.
* Added a `/changelog` page and moved landing, docs, legal and dashboard type, spacing and labels onto one scale.
* Fixed self-update (`hivemd update` and the dashboard Update button) so it only updates HiveMD's own checkout, never the project it is managing.
* Fixed vault paths so they are normalized before the agent `tasks/` write guard runs.

</details>

<details>
<summary><strong>[0.1.11] - 2026-12-09 — Live Dashboard Sync & Automatic Model Routing</strong></summary>

* Added live dashboard sync over server-sent events and a one-click self-update.
* Added automatic model routing, auto-tier claims from the dashboard and the `/next-hivemd` workflow.
* Added an Example Demo banner for the public demo site (`VITE_DEMO_SITE`).
* Widened the Task Inspector panel and made audit log filters clearer, with prefix matching.
* Fixed the vault so it opens a real file instead of an empty selection.

</details>

<details>
<summary><strong>[0.1.10] - 2026-12-09 — Codex, Gemini CLI & OpenCode Support + Dark Mode</strong></summary>

* Added 1-click MCP auto-connect and Works-with branding for **Codex** (`~/.codex/config.toml` TOML), **Gemini CLI** (`~/.gemini/settings.json`), and **OpenCode** (`~/.config/opencode/opencode.json`).
* Added system-aware **Light / Dark Mode** (`ThemeToggle`, zero-FOUC `<meta name="color-scheme">`, and full theme-adaptive SVGs & graphs).
* Added `hivemd --version` / `-v`, centralized version resolution from root `package.json`, `pnpm install:global`, and `pnpm publish:npm`.
* Made Kanban cards clickable across the entire card surface, eliminated sample-data reload flash, and expanded Trust & Legal pages (`/security`, `/privacy`, `/terms`).

</details>

<details>
<summary><strong>[0.1.0] - 2026-12-08 — Initial Open-Source Release</strong> (Click to expand)</summary>

* Built-in standalone Obsidian-grade Markdown Vault (`VaultView` + `VaultMarkdownEditor`) with multi-tab drafts, syntax highlighting, YAML Properties, callouts, interactive checklists, `⌘K` Quick Switcher, full-text search, drag-and-drop moves, rename with `[[wikilink]]` auto-update, image paste/upload (`assets/`), debounced auto-save, Outline TOC, and 1-hop Local Graph.
* Full shadcn/ui `ScrollArea` migration (`@radix-ui/react-scroll-area`) and Header / Scrollable Body / Footer modals across the dashboard.
* 11-tool MCP server (`stdio` + Streamable HTTP `/api/mcp`), `hivemark://vault/note/{slug}` resource template, and `next-task` prompt.
* Hybrid SQLite WAL (`node:sqlite`) + PostgreSQL (`FOR UPDATE SKIP LOCKED`) repository layer and Evidence Gate.

</details>

---

## Community & Contributing

We welcome community contributions, bug reports, MCP tool ideas, and documentation improvements!

- **[Contributing Guidelines](CONTRIBUTING.md)**: Development setup, workspace commands, and PR lifecycle.
- **[Code of Conduct](CODE_OF_CONDUCT.md)**: Contributor Covenant v2.1 standards.
- **[Issue Templates](.github/ISSUE_TEMPLATE/)**: Structured forms for [Bug Reports](.github/ISSUE_TEMPLATE/bug_report.yml) and [Feature Requests](.github/ISSUE_TEMPLATE/feature_request.yml).
- **[Pull Request Template](.github/PULL_REQUEST_TEMPLATE.md)**: Standard verification checklist for all pull requests.

### Verification Commands

```bash
pnpm build
pnpm typecheck
pnpm lint
pnpm test
```

---

## <a id="security"></a>Security Policy

HiveMD enforces vault path-traversal guards (`realpathSync`), `tasks/` MCP write protection, `execFile` Git verification, strict image MIME whitelisting, CSWSH Origin checks, and HTML sanitization (`safeSetHTML`). To report security vulnerabilities privately, please review our **[Security Policy](SECURITY.md)** or email **[contact@pyaephyomaung.dev](mailto:contact@pyaephyomaung.dev)**.

---

## <a id="support"></a>Support the Project

HiveMD is free and open-source, built in spare time for multi-agent engineering teams. If HiveMD saves you hours of context-wrangling, duplicate agent edits, or manual task handoffs, consider supporting the project:

<p align="center">
  <a href="https://github.com/sponsors/pyaephyomaungdev" target="_blank" rel="noopener noreferrer">
    <img src="https://img.shields.io/badge/Sponsor_on_GitHub-ea4aaa?style=for-the-badge&logo=github-sponsors&logoColor=white" alt="GitHub Sponsors" />
  </a>
  &nbsp;&nbsp;
  <a href="https://www.buymeacoffee.com/pyaephyomaa" target="_blank" rel="noopener noreferrer">
    <img src="https://img.shields.io/badge/Buy_Me_A_Coffee-Support_HiveMD-FFDD00?style=for-the-badge&logo=buymeacoffee&logoColor=black&labelColor=black" alt="Buy Me A Coffee" />
  </a>
</p>

Every sponsor and coffee helps keep HiveMD fast, local-first, and vendor-independent. 🙏

---

## License

MIT © [Pyae Phyo Maung](https://pyaephyomaung.dev) — Free and open-source for developers and teams worldwide.
