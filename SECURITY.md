# Security Policy

## Supported Versions

| Version | Supported |
| --- | --- |
| `main` | Yes |

## Reporting a Vulnerability

If you discover a security vulnerability in HiveMD, please **do not** open a public GitHub issue. Instead, report it privately via **[contact@pyaephyomaung.dev](mailto:contact@pyaephyomaung.dev)** with reproduction details and affected package paths. We aim to acknowledge reports within 48 hours.

## Built-In Security Boundaries

HiveMD enforces the following security controls by default across Local, Cloudflare D1/Worker, and PostgreSQL modes (see [`docs/SECURITY-AUDIT.md`](docs/SECURITY-AUDIT.md) for the full boundary audit):

- **Fail-Closed Remote Startup Guard:** Binding to a non-loopback host (`0.0.0.0`) or connecting to a remote database (`postgres://`, `d1://`) with `AUTH_MODE=local` is blocked at startup unless explicitly overridden.
- **Scoped Workspace RBAC (`admin` / `agent` / `viewer`):** Tokens are stored exclusively as SHA-256 hashes (`workspace_tokens`) and verified with constant-time comparison (`timingSafeEqual` / Web Crypto). `agent` tokens cannot overwrite `tasks/*.md` or delete/rename arbitrary vault files; `viewer` tokens are strictly read-only across REST and MCP.
- **Session Cookie & CSRF Protection:** Browser logins exchange tokens for `HttpOnly; SameSite=Strict` HMAC-signed cookies verified live against revocable DB hashes, with `Origin` / `Sec-Fetch-Site` CSRF validation on mutations.
- **MCP HTTP DNS-Rebinding & Payload Guards:** Standalone `--http` MCP validates `Host` and `Origin` headers against loopback allowlists, enforces `1 MB` JSON-RPC body caps, and blocks non-loopback binds without Bearer auth.
- **Vault Path & Image Polyglot Guards:** Every path is canonicalized (`assertWithinVault`), rejects dot-prefixed segments (`.git`, `.hivemark`, `.env`), caps Markdown notes at `2 MB`, verifies PNG/JPEG/WebP/GIF binary magic bytes (`detectImageMagicMime`), and serves assets with `Content-Security-Policy: default-src 'none'; sandbox` and `X-Content-Type-Options: nosniff`.
- **XSS, Rate Limiting & Log Redaction:** Rendered Markdown sanitizes HTML (`safeSetHTML`) and blocks `javascript:`/`vbscript:`/`data:`/`file:` URLs (`sanitizeMarkdownUrl`); auth failures trigger `429` sliding-window rate limits; audit logs redact tokens and secrets via `sanitizeLogPayload`.
