# HiveMD security review

> This is a self-review by the maintainers. HiveMD has not had an independent, third-party security audit. If you find a gap, please report it as described in [SECURITY.md](../SECURITY.md).

This document summarizes the boundary-by-boundary review and the implemented controls across HiveMD (`@hivemd/core`, `@hivemd/db`, `@hivemd/mcp-server`, `@hivemd/api`, `@hivemd/worker`, and `@hivemd/web`).

## Threat Model & Trust Boundaries

| # | Trust Boundary | Vulnerability / Risk Addressed | Implemented Control |
| :--- | :--- | :--- | :--- |
| 1 | **MCP Streamable HTTP (`packages/mcp-server/src/http.ts`, `cli.ts`)** | DNS-rebinding from malicious browser tabs hitting `127.0.0.1:4315/mcp`, unauthenticated non-loopback exposure, oversized JSON-RPC DoS | `allowedHosts` loopback validation (`403`), `Origin` validation (`403`), constant-time SHA-256 `expectedBearerToken` (`401`), `1 MB` payload cap (`413`), and fail-closed startup if `--http` binds non-loopback without a token |
| 2 | **API Startup Config (`apps/api/src/config.ts`, `create-app.ts`)** | Accidentally deploying `0.0.0.0` or remote `postgres://`/`d1://` with `AUTH_MODE=local` | `validateApiSecurityConfig()` fails closed at startup unless `AUTH_MODE=token` (`>=32`-char `HIVEMD_ADMIN_TOKEN`), `clerk`, or `cloudflare_access` is configured |
| 3 | **RBAC & Evidence-Gate Integrity (`apps/api/src/auth/auth.guard.ts`, `vault.controller.ts`, `mcp.ts`, `apps/worker/src/index.ts`)** | Agent or viewer tokens bypassing Evidence Gate by overwriting `tasks/*.md` or deleting files | Scoped `admin` / `agent` / `viewer` RBAC: `viewer` is strictly read-only (`readOnly` MCP + `GET`-only REST); `agent` is blocked (`403`) from `PUT/POST` on `tasks/*.md` and `DELETE/rename` on vault files |
| 4 | **Browser Sessions & CSRF (`auth.controller.ts`, `auth.guard.ts`, `use-hivemd.ts`)** | Storing raw Bearer tokens in `localStorage` (XSS theft) or cross-origin cookie mutations | `POST /api/auth/session` issues `HttpOnly; SameSite=Strict` HMAC-SHA256 cookies referencing DB-revocable token hashes; mutations via cookie require same-origin `Origin` or `Sec-Fetch-Site: same-origin` |
| 5 | **Asset Upload Polyglot Defense (`packages/core/src/vault/asset-guard.ts`, `service.ts`, `cloud-vault.ts`)** | Uploading HTML/SVG/JS disguised with `mimeType: "image/png"` | `detectImageMagicMime()` verifies PNG/JPEG/WebP/GIF binary magic bytes before storage; asset downloads set `Content-Security-Policy: default-src 'none'; sandbox` and `X-Content-Type-Options: nosniff` |
| 6 | **Vault Path & Host OS Leak (`service.ts`, `vault.controller.ts`, `health.controller.ts`)** | Traversal into nested hidden directories (`knowledge/.hivemark`, `.git`), oversized notes, or leaking server filesystem paths | Every path segment checked against `.`, `..`, leading `.`, and control chars (`assertWithinVault`); `2 MB` note cap; `200`-char search cap; `GET /api/vault/tree` omits `vaultPath`; unauthenticated `/api/health` omits workspace IDs |
| 7 | **Brute-Force & DoS Rate Limiting (`apps/api/src/http/rate-limiter.ts`, `apps/worker/src/index.ts`)** | Credential stuffing against `POST /api/auth/session` or Bearer auth; upload/search flooding | Sliding-window limiter blocks IP after `10` failed (`401`) auth attempts/min (`429` + `Retry-After`) and enforces per-route upload/search quotas |
| 8 | **Markdown Preview XSS (`apps/web/src/lib/vault-markdown.ts`, `sanitize.ts`)** | `javascript:`, `vbscript:`, `data:`, `file:` or `//` links in rendered Markdown | `sanitizeMarkdownUrl()` strips control chars and whitelists safe relative paths + `https:`/`http:`/`mailto:`; `safeSetHTML()` sanitizes DOM via Sanitizer API / DOMPurify and adds `rel="noopener noreferrer"` |
| 9 | **SQL Parameterization & Log Redaction (`packages/db/src/d1/*`, `sanitize.ts`)** | SQL injection in D1/SQLite/PG, SSRF in D1 account/database URLs, or secrets leaked into `agent_logs` | 100% `?`-bound prepared statements; `validateCloudflareResourceId()` regex enforcement; `sanitizeLogPayload()` scrubs `token`, `secret`, `password`, `authorization`, `hmd_*`, and `Bearer` strings |

## Automated Security Regression Coverage

- `packages/db/test/d1.test.ts` — D1 atomic `claimNextTask`, token hashing/revocation/expiry, log redaction, SSRF ID rejection
- `packages/mcp-server/test/http-security.test.ts` — DNS-rebinding `Host` block, `Origin` block, Bearer auth, `1 MB` payload cap
- `apps/api/test/security.e2e.test.ts` — Fail-closed config, RBAC matrix, cookie CSRF, image polyglot rejection, hidden folder traversal, rate limiting
- `apps/worker/test/worker.test.ts` — Cloudflare Worker auth, RBAC, D1 vault CRUD, and `/api/mcp` tool execution
