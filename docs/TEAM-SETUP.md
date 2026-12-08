# HiveMD Team & Sync Setup Guide

HiveMD separates **Personal Mode** (default, zero config, offline) from **Team Mode** (opt-in multi-user / multi-machine coordination).

## How Database & Vault Sync Work

1. **Personal Mode (`node:sqlite` WAL — Default):**
   - When `DATABASE_URL` is unset, `@hivemark/db` creates `<vault>/.hivemark/hivemark.db` in SQLite `WAL` mode (`busy_timeout = 5000`, `BEGIN IMMEDIATE` transactions).
   - Multiple local agents (Antigravity, Claude Code, Cursor, ZCode) on the same machine can call `claim_next_task` concurrently without race conditions.
2. **Team Mode — What Syncs Where?**
   - **Database State (Tasks, Locks, Graph Nodes/Edges, Audit Logs, Scoped Tokens):** Shared across teammates via **Cloudflare D1** (single-statement atomic `UPDATE ... RETURNING *`) or **PostgreSQL** (`SELECT ... FOR UPDATE SKIP LOCKED`).
   - **Markdown `.md` Files & Image `assets/`:**
     - In **Cloudflare Free Stack (`apps/worker`)**, `.md` files live directly in D1 (`vault_files`) and images live in Cloudflare R2 (`VAULT_ASSETS`) or D1 (`vault_assets` fallback), so everyone sees live edits immediately from the browser and `/api/mcp`.
     - In **Git + Remote D1 Hybrid (`d1://`)**, each developer keeps `.md` files in their Git repo while task locks & board state coordinate through Cloudflare D1.

---

## Interactive Lane Switcher (`pnpm run setup`)

Run `pnpm run setup` to open the interactive TUI wizard:
1. **Choose Workspace Lane (`↑/↓` + `Enter`):** Switch between **Personal Mode (Default)** and **Team Mode (Opt-In: Cloudflare Workers + D1, Git + D1, or Docker + Postgres)**.
2. **Multi-Select Detected IDEs (`Space` toggle, `a` all, `Enter` confirm):** Automatically detects **Antigravity**, **Claude Code**, **Cursor**, and **ZCode**, creates `.bak` backups, and writes either local stdio or remote `/api/mcp` configs.
3. **Friendly Local Domain:** Open `http://hivemd.localhost:4310` (or `pnpm run open`) natively in your browser with zero `/etc/hosts` or `sudo` needed.

---

## Option 1: Free Cloudflare Workers + D1 Stack (`$0/mo`)

### One-Click Deploy
[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/pyaephyomaungdev/HiveMD)

### CLI Setup (`pnpm run setup:cloudflare`)
```bash
pnpm install
pnpm run setup:cloudflare
```
Or manually:
```bash
npx wrangler login
npx wrangler d1 create hivemd-db
# Paste database_id into wrangler.jsonc -> d1_databases[0].database_id
npx wrangler d1 migrations apply hivemd-db --remote
pnpm --filter @hivemark/web build
npx wrangler secret put HIVEMARK_ADMIN_TOKEN   # >= 32 random chars
npx wrangler deploy
```

> **Optional R2 Bucket:** Workers + D1 + Static Assets work on Cloudflare's Free Tier with zero credit card required (images automatically store in D1 `vault_assets`). If you also enable R2, uncomment `r2_buckets` in `wrangler.jsonc` for larger binary storage.

---

## Option 2: Git-Backed Local Vault + Remote Cloudflare D1 (`d1://`)

```bash
pnpm run setup -- --mode=d1-local
```
Set `HIVEMARK_CF_ACCOUNT_ID`, `HIVEMARK_CF_D1_DATABASE_ID`, and `HIVEMARK_CF_API_TOKEN` in `.env` (or pass `DATABASE_URL=d1://<accountId>:<apiToken>@<databaseId>`), ensure `AUTH_MODE=token` and a `>=32`-char `HIVEMARK_ADMIN_TOKEN`, then run `pnpm run dev`.

---

## Option 3: Self-Hosted Docker + PostgreSQL

```bash
pnpm run setup -- --mode=postgres
docker compose up -d
```
Open `http://localhost:4310` and sign in with your generated `HIVEMARK_ADMIN_TOKEN`.

---

## Scoped Token Roles & Remote MCP Config

Admins can mint and revoke scoped tokens inside the Web Dashboard (**MCP & Keys**) or via `POST /api/auth/tokens`:

| Role | Prefix | Capabilities |
| :--- | :--- | :--- |
| **`admin`** | `hmd_admin_...` | Full Vault CRUD, Task Lifecycle, Token Mint/Revoke |
| **`agent`** | `hmd_agent_...` | MCP Tools, Task Claim/Handoff/Complete, `knowledge/` & `clusters/` writes (blocked from `tasks/*.md` overwrite & file deletion) |
| **`viewer`** | `hmd_view_...` | Strictly Read-Only across REST and MCP |

Teammates can auto-register all detected IDEs with one command:

```bash
pnpm run connect -- --url https://your-hivemd.workers.dev/api/mcp --token hmd_agent_...
```

Or connect **Antigravity**, **Claude Code**, **Cursor**, or **ZCode** manually to the shared team workspace with:

```json
{
  "mcpServers": {
    "hivemd": {
      "url": "https://your-hivemd.workers.dev/api/mcp",
      "headers": {
        "Authorization": "Bearer hmd_agent_..."
      }
    }
  }
}
```
