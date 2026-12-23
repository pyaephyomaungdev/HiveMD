# Contributing to HiveMD

Thank you for your interest in contributing to **HiveMD**!

## Prerequisites

- **Node.js `>= 22.13.0`** (required for built-in `node:sqlite`)
- **pnpm `>= 10.12.1`** (`corepack enable`)

## Local Development Setup

```bash
pnpm install
pnpm run dev
```

- Web UI: `http://localhost:5173`
- API + WebSocket + `/api/mcp`: `http://127.0.0.1:4310`

## Workspace Commands

Run all quality gates before opening a pull request:

```bash
pnpm build
pnpm typecheck
pnpm lint
pnpm test
```

Husky runs ESLint (`--max-warnings 0`) on staged files and a full type check before each commit. CI runs the commands above on every pull request.

The storage tests also cover PostgreSQL when you give them a database (CI always does):

```bash
docker run -d --rm --name hivemd-test-pg -e POSTGRES_USER=hivemd -e POSTGRES_DB=hivemd -e POSTGRES_PASSWORD=test -p 55432:5432 postgres:16-alpine
HIVEMD_TEST_POSTGRES_URL=postgres://hivemd:test@localhost:55432/hivemd pnpm test
```

## Where Things Live

- **MCP tools:** names, descriptions and inputs are in `packages/core/src/mcp/tools.ts`. Handlers are in `packages/mcp-server/src/mcp.ts` (local) and `apps/worker/src/index.ts` (Cloudflare). Add a tool to all three; a test fails if they differ.
- **Storage:** a change to `HivemdRepository` needs all three adapters in `packages/db/src` and a case in `packages/db/test/repository-contract.test.ts`.
- **Release notes:** add user-visible changes to `CHANGELOG.md` and `apps/web/src/data/changelog.ts`.

New here? Issues labelled [`good first issue`](https://github.com/pyaephyomaungdev/HiveMD/labels/good%20first%20issue) are a good start. For anything large, open an issue first so we can agree on the approach.

## Coding & Architecture Guidelines

1. **Markdown Source of Truth:** Never mutate task state solely in SQLite/PostgreSQL without syncing the corresponding `.md` file atomically (`writeVaultFileAtomic`).
2. **Security Boundaries:**
   - All vault file reads/writes must pass `assertWithinVault`.
   - `write_vault_note` MCP tool must never bypass `create_task`, `handoff_task`, or `complete_task` for files under `tasks/`.
   - All rendered Markdown HTML in `@hivemd/web` must flow through `renderSafeMarkdown` / `safeSetHTML`.
3. **Design Tokens:** Use HiveMD CSS tokens (`hm-*` / `var(--hm-*)`) in UI components rather than raw hex colors.
4. **Tests:** Add unit or E2E coverage in the relevant package (`packages/*/test` or `apps/*/test`) for any new behavior or bug fix.
