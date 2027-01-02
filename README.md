<div align="center">
  <img src="apps/web/public/favicon.svg" width="72" height="72" alt="" />
  <h1>HiveMD</h1>
  <p><strong>A shared task board and Markdown vault for your coding agents.</strong></p>
  <p>Run Claude Code, Codex, Cursor, Gemini CLI, Antigravity, OpenCode and ZCode on the same project<br />without two of them taking the same task or editing the same files.</p>

  <p>
    <a href="https://github.com/pyaephyomaungdev/HiveMD/actions/workflows/ci.yml"><img src="https://github.com/pyaephyomaungdev/HiveMD/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
    <a href="https://www.npmjs.com/package/hivemd"><img src="https://img.shields.io/npm/v/hivemd?color=0F6B54" alt="npm version" /></a>
    <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/node-%3E%3D22.13-171614" alt="Node.js 22.13 or newer" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-0F6B54" alt="MIT license" /></a>
  </p>

  <p>
    <a href="https://hivemd.pyaephyomaung.dev">Website and demo</a>
    ·
    <a href="#quickstart">Quickstart</a>
    ·
    <a href="#mcp-server">MCP tools</a>
    ·
    <a href="#documentation">Documentation</a>
    ·
    <a href="CHANGELOG.md">Changelog</a>
  </p>
</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/board-dark.png" />
  <img src="docs/images/board-light.png" alt="HiveMD task board: two tasks claimed by claude-code and gemini-cli with lease timers, one in review, one done and verified" width="100%" />
</picture>

## <a id="quickstart"></a>Quickstart

You need Node.js 22.13 or newer. No account, database server or `.env` file.

```bash
npx -y hivemd@latest init   # creates ./.hivemd/vault and connects the agents it finds
npx -y hivemd@latest web    # starts the dashboard at http://localhost:4310/app
```

Create a task in the dashboard, then type `/next-hivemd` in your agent. It claims the task, reads the linked notes, does the work and records the commit and test result.

`init` backs up each agent's MCP config before changing it. To add HiveMD by hand:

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

A vault works on one Git repository. A vault at `<project>/.hivemd/vault` already knows its project. For a vault anywhere else, run `hivemd bind --vault /path/to/your-vault` once from the project folder.

Agents only reach the vault of the project they have open, even with one config for all projects. [More](docs/REPOSITORIES.md)

## Why HiveMD

- **One agent per task.** Claiming is atomic and leased, so two agents never get the same task and a crashed agent's task returns to the board.
- **One agent per file.** Give a task a `scope` such as `apps/web/**` and no overlapping task can be claimed meanwhile. Each task can also get its own git worktree. [More](docs/PARALLEL-AGENTS.md)
- **The right context, not the whole repo.** Notes and tasks link with `[[wikilinks]]`, and agents fetch only what is one or two links away.
- **Done means checked.** Completing a task requires a git commit that exists and a test result. Tasks waiting on it unlock automatically.
- **Work survives a handoff.** Agents save checkpoints with decisions, blockers and next steps, and another agent can resume from them. [More](docs/HANDOFF.md)
- **Cheaper models for easier tasks.** Tasks carry a complexity tier, matched against current model prices.
- **Your files stay yours.** Tasks and notes are plain Markdown on your disk, indexed by a local SQLite file.

| Vault | Graph |
| :---: | :---: |
| ![Vault with a note open in split view, its properties and backlinks](docs/images/vault.png) | ![Graph of tasks and notes linked to one cluster](docs/images/graph.png) |

## Sharing with a team

HiveMD is local by default. To share one workspace between people or machines, pick a backend:

| Setup | Vault files | Database | Command |
| :--- | :--- | :--- | :--- |
| Local (default) | Your disk | SQLite, built into Node.js | `npx -y hivemd@latest init` |
| Cloudflare | D1, with optional R2 | Cloudflare D1 | `pnpm run setup:cloudflare` |
| Git and remote D1 | Your git repository | Cloudflare D1 | `pnpm run setup -- --mode=d1-local` |
| Docker | Docker volume | PostgreSQL 16 | `pnpm run setup -- --mode=postgres && docker compose up -d` |

The `pnpm` commands run from a clone of this repository. [Team setup](docs/TEAM-SETUP.md) covers access tokens, Docker and connecting agents remotely.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/pyaephyomaungdev/HiveMD)

## <a id="mcp-server"></a>MCP tools

19 tools, 3 resources and a `next-task` prompt, over stdio or Streamable HTTP.

<details>
<summary>Show all tools</summary>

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
| Tool | `verify_remote_commit` | Check that a checkpoint commit is on its shared GitHub branch and save the result for the next agent |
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

</details>

## <a id="architecture"></a>How it fits together

```mermaid
flowchart LR
  A["Coding agents"] -->|MCP| M["HiveMD service"]
  U["You"] --> UI["Web dashboard"]
  UI --> M
  M --> V["Markdown vault"]
  M --> DB["SQLite / Cloudflare D1 / PostgreSQL"]
```

| Folder | Contents |
| :--- | :--- |
| `apps/web` | Dashboard and website (React, Vite, Tailwind) |
| `apps/api` | Team server: REST, WebSocket and MCP (NestJS) |
| `apps/worker` | The same server for Cloudflare Workers |
| `packages/core` | Task rules, path locks, Markdown parsing, model tiers, MCP tool definitions |
| `packages/db` | SQLite, D1 and PostgreSQL storage |
| `packages/mcp-server` | Local MCP server, local dashboard server and the `hivemd` CLI |
| `packages/cli` | Builds the npm package |

## <a id="updates"></a>Updating

Run `hivemd update`, or use the Update button in the dashboard. Your vault is not touched. With Docker, run `git pull && docker compose up -d --build`.

## <a id="documentation"></a>Documentation

- [Team setup](docs/TEAM-SETUP.md)
- [Configuration](docs/CONFIGURATION.md)
- [Parallel agents: path locks and worktrees](docs/PARALLEL-AGENTS.md)
- [Task handoff and GitHub history](docs/HANDOFF.md)
- [Background notifications on Cloudflare](docs/NOTIFICATIONS.md)
- [Security review](docs/SECURITY-AUDIT.md)
- [Releasing](docs/RELEASING.md)

## Contributing

Bug reports, ideas and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md); everyone is expected to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

```bash
git clone https://github.com/pyaephyomaungdev/HiveMD.git
cd HiveMD
pnpm install && pnpm build
pnpm dev
```

## <a id="security"></a>Security

Please report vulnerabilities privately, as described in [SECURITY.md](SECURITY.md).

## <a id="support"></a>Support

HiveMD is free and built in spare time. You can support it through [GitHub Sponsors](https://github.com/sponsors/pyaephyomaungdev) or [Buy Me a Coffee](https://www.buymeacoffee.com/pyaephyomaa).

## License

[MIT](LICENSE) © [Pyae Phyo Maung](https://pyaephyomaung.dev)
