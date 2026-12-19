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

Husky pre-commit hooks run ESLint (`--max-warnings 0`) on staged TypeScript/JavaScript files.

## Coding & Architecture Guidelines

1. **Markdown Source of Truth:** Never mutate task state solely in SQLite/PostgreSQL without syncing the corresponding `.md` file atomically (`writeVaultFileAtomic`).
2. **Security Boundaries:**
   - All vault file reads/writes must pass `assertWithinVault`.
   - `write_vault_note` MCP tool must never bypass `create_task`, `handoff_task`, or `complete_task` for files under `tasks/`.
   - All rendered Markdown HTML in `@hivemark/web` must flow through `renderSafeMarkdown` / `safeSetHTML`.
3. **Design Tokens:** Use HiveMD CSS tokens (`hm-*` / `var(--hm-*)`) in UI components rather than raw hex colors.
4. **Tests:** Add unit or E2E coverage in the relevant package (`packages/*/test` or `apps/*/test`) for any new behavior or bug fix.
