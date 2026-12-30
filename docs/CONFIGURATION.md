# Configuration

HiveMD needs no configuration for local use. Set these when you run a server or share a workspace. [`.env.example`](../.env.example) has a template.

| Variable | Default | Description |
| :--- | :--- | :--- |
| `HIVEMD_VAULT_PATH` | `./.hivemd/vault` | Root directory of the Markdown vault |
| `HIVEMD_REPO_ROOT` | *(unset)* | Limits a server to this Git repository, like `--repo`. When unset, see [how the vault is chosen](REPOSITORIES.md#how-the-vault-is-chosen) |
| `HIVEMD_API_PORT` | `4310` | NestJS API / WebSocket / `/api/mcp` port (also accepts `PORT` or `HIVEMD_PORT`) |
| `HIVEMD_API_HOST` | `127.0.0.1` | API bind host  |
| `DATABASE_URL` | *(unset -> SQLite WAL)* | PostgreSQL (`postgres://...`) or Cloudflare D1 (`d1://...`) URL for team mode |
| `AUTH_MODE` | `local` | `local`, `token`, `clerk`, or `cloudflare_access` |
| `HIVEMD_ADMIN_TOKEN` | *(unset)* | Admin Bearer token (>=32 chars) required for `AUTH_MODE=token` |
| `CLERK_SECRET_KEY` | *(unset)* | Clerk backend secret key when `AUTH_MODE=clerk` |
| `HIVEMD_AGENT_API_TOKEN` | *(unset)* | Static Bearer token for headless agents & `/api/mcp` |
| `HIVEMD_CORS_ORIGINS` | `http://localhost:5173,...` | Allowed browser origins for REST & WebSockets |
| `HIVEMD_UPDATE_REPO` | *(unset)* | Optional `owner/repo` fallback for GitHub Releases OTA update checks |

The Cloudflare Worker also reads the GitHub and push settings in [NOTIFICATIONS.md](NOTIFICATIONS.md).

## Names from before v0.3.0

HiveMD was first called Hivemark. Every `HIVEMARK_*` variable still works: HiveMD copies it to the matching `HIVEMD_*` name unless that one is set too, and local processes print a notice. Rename them when convenient.

These names are part of stored data or of the MCP interface, so they have not changed: the `.hivemark/` folder and `hivemark.db` inside a vault, and the `hivemark://` resource URIs.
