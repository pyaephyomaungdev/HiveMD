import { ArrowRight, FileText, Lock, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { BrandMark } from "@/components/ui/brand-mark";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ThemeToggle } from "@/components/ui/theme-toggle";

export type LegalPageKind = "privacy" | "terms" | "security";

export interface LegalPageProps {
  page: LegalPageKind;
  onSelectPage: (page: LegalPageKind) => void;
  onOpenDocs: () => void;
  onOpenDashboard: () => void;
  onNavigateLanding: () => void;
}

const LEGAL_TABS: Array<{
  id: LegalPageKind;
  label: string;
  icon: typeof ShieldCheck;
}> = [
  { id: "security", label: "Security", icon: ShieldCheck },
  { id: "privacy", label: "Privacy Policy", icon: Lock },
  { id: "terms", label: "Terms & Conditions", icon: FileText },
];

export function LegalPage({
  page,
  onSelectPage,
  onOpenDocs,
  onOpenDashboard,
  onNavigateLanding,
}: LegalPageProps) {
  return (
    <div className="flex h-dvh w-screen flex-col overflow-hidden bg-hm-canvas text-hm-ink">
      {/* Top Navbar */}
      <header className="flex h-16 shrink-0 items-center justify-between border-b border-hm-border bg-hm-surface px-6">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onNavigateLanding}
            className="flex items-center gap-2.5 text-[15px] font-semibold tracking-tight text-hm-ink cursor-pointer"
          >
            <BrandMark className="h-6 w-6" />
            <span>HiveMD</span>
          </button>
          <Badge tone="neutral" className="font-mono text-[11px]">
            Trust &amp; Legal
          </Badge>
        </div>

        <div className="flex items-center gap-2.5">
          <ThemeToggle />
          <Button variant="ghost" size="sm" onClick={onOpenDocs}>
            Docs
          </Button>
          <Button variant="primary" size="sm" onClick={onOpenDashboard}>
            Open Dashboard
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </header>

      {/* Sub-navigation Tabs */}
      <div className="shrink-0 border-b border-hm-border bg-hm-subtle/60 px-6 py-2.5">
        <div className="mx-auto flex max-w-[860px] flex-wrap items-center gap-2">
          {LEGAL_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = page === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectPage(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-[7px] border px-3 py-1.5 text-[12.5px] font-medium transition-colors cursor-pointer ${
                  active
                    ? "border-hm-border bg-hm-surface text-hm-ink"
                    : "border-transparent text-hm-ink-muted hover:bg-hm-surface/60 hover:text-hm-ink"
                }`}
              >
                <Icon
                  className={`h-3.5 w-3.5 ${
                    active ? "text-hm-accent" : "text-hm-ink-muted"
                  }`}
                />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable Legal Content */}
      <ScrollArea className="flex-1 min-h-0" viewportClassName="p-6 lg:p-10">
        <article className="mx-auto max-w-[860px] space-y-6 pb-12 text-[13.5px] leading-relaxed text-hm-ink-muted">
          {page === "privacy" && (
            <div className="rounded-[12px] border border-hm-border bg-hm-surface p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hm-border pb-3">
                <div>
                  <h1 className="text-[20px] font-semibold tracking-tight text-hm-ink">
                    Privacy Policy
                  </h1>
                  <p className="mt-0.5 text-[12px] text-hm-ink-muted">
                    Effective December 2026 · Applies to HiveMD CLI, Web Dashboard &amp; MCP Server
                  </p>
                </div>
                <Badge tone="accent" className="font-mono text-[11px]">
                  Zero Telemetry
                </Badge>
              </div>
              <p>
                HiveMD is local-first, open-source software. We do not operate a
                centralized tracking server, and we never collect analytics,
                telemetry, vault contents, prompt history, or API tokens.
              </p>
              <div className="space-y-2">
                <h2 className="text-[15px] font-semibold text-hm-ink">
                  1. Local-First by Design (Personal Mode)
                </h2>
                <p>
                  All Markdown notes, task definitions, execution logs, and graph
                  edges remain strictly on your local machine inside{" "}
                  <code className="font-mono text-hm-ink">
                    &lt;vault&gt;/.hivemark/hivemark.db
                  </code>{" "}
                  and your vault directory. Soft-deleted tasks are archived locally
                  under{" "}
                  <code className="font-mono text-hm-ink">.hivemark/trash/</code>.
                  UI preferences such as your Light/Dark mode override are stored
                  solely in browser{" "}
                  <code className="font-mono text-hm-ink">localStorage</code>.
                </p>
              </div>
              <div className="space-y-2">
                <h2 className="text-[15px] font-semibold text-hm-ink">
                  2. Optional Outbound Network Requests
                </h2>
                <ul className="list-disc space-y-1.5 pl-5">
                  <li>
                    <strong className="text-hm-ink">
                      Model Pricing Catalog Sync:
                    </strong>{" "}
                    An optional 24-hour sync fetches public model pricing metadata
                    (OpenRouter / LiteLLM). Disable it anytime with{" "}
                    <code className="font-mono text-hm-ink">
                      HIVEMARK_SKIP_REMOTE_MODEL_SYNC=true
                    </code>
                    .
                  </li>
                  <li>
                    <strong className="text-hm-ink">
                      OTA Version Check:
                    </strong>{" "}
                    The dashboard and{" "}
                    <code className="font-mono text-hm-ink">hivemd update</code>{" "}
                    check the public npm registry (or optional{" "}
                    <code className="font-mono text-hm-ink">
                      HIVEMARK_UPDATE_REPO
                    </code>
                    ) once every 24 hours to see if a newer release exists. Zero
                    workspace data or credentials are transmitted.
                  </li>
                </ul>
              </div>
              <div className="space-y-2">
                <h2 className="text-[15px] font-semibold text-hm-ink">
                  3. Self-Hosted Team Mode (Cloudflare D1 / PostgreSQL)
                </h2>
                <p>
                  When you opt into Team Mode, all workspace data is stored
                  exclusively inside your own Cloudflare account (D1/R2) or your
                  own PostgreSQL database. Browser authentication cookies use{" "}
                  <code className="font-mono text-hm-ink">
                    HttpOnly; SameSite=Strict
                  </code>{" "}
                  flags solely for session verification.
                </p>
              </div>
              <div className="space-y-2">
                <h2 className="text-[15px] font-semibold text-hm-ink">
                  4. Data Retention &amp; Deletion
                </h2>
                <p>
                  You retain 100% ownership and control over your data. You can
                  export, move, or permanently delete your Markdown vault, SQLite
                  database, or browser storage at any time without third-party
                  involvement.
                </p>
              </div>
              <div className="space-y-2">
                <h2 className="text-[15px] font-semibold text-hm-ink">
                  5. Contact
                </h2>
                <p>
                  Privacy inquiries:{" "}
                  <a
                    href="mailto:contact@pyaephyomaung.dev"
                    className="font-medium text-hm-accent hover:underline"
                  >
                    contact@pyaephyomaung.dev
                  </a>
                </p>
              </div>
            </div>
          )}

          {page === "terms" && (
            <div className="rounded-[12px] border border-hm-border bg-hm-surface p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hm-border pb-3">
                <div>
                  <h1 className="text-[20px] font-semibold tracking-tight text-hm-ink">
                    Terms &amp; Conditions
                  </h1>
                  <p className="mt-0.5 text-[12px] text-hm-ink-muted">
                    Effective December 2026 · MIT Open-Source License
                  </p>
                </div>
                <Badge tone="neutral" className="font-mono text-[11px]">
                  MIT License
                </Badge>
              </div>
              <p>
                HiveMD is licensed under the MIT License (Copyright © 2026 Pyae Phyo
                Maung). You are free to use, copy, modify, merge, publish,
                self-host, and distribute the software for personal or commercial
                team workflows, subject to including the copyright and permission
                notice.
              </p>
              <div className="space-y-2">
                <h2 className="text-[15px] font-semibold text-hm-ink">
                  1. Agent Execution &amp; Human Oversight
                </h2>
                <p>
                  Coding agents connected via MCP (such as{" "}
                  <code className="font-mono text-hm-ink">claim_next_task</code>,{" "}
                  <code className="font-mono text-hm-ink">complete_task</code>, and{" "}
                  <code className="font-mono text-hm-ink">write_vault_note</code>)
                  operate on your local repository and vault under your direction.
                  You are responsible for reviewing generated code, git commits,
                  and Evidence Gate test summaries before merging or deploying to
                  production.
                </p>
              </div>
              <div className="space-y-2">
                <h2 className="text-[15px] font-semibold text-hm-ink">
                  2. Self-Hosted Credentials &amp; Backups
                </h2>
                <p>
                  When deploying Team Mode to Cloudflare Workers, D1, R2, or Docker
                  PostgreSQL, you are responsible for safeguarding your{" "}
                  <code className="font-mono text-hm-ink">HIVEMARK_ADMIN_TOKEN</code>{" "}
                  and{" "}
                  <code className="font-mono text-hm-ink">
                    HIVEMARK_AGENT_API_TOKEN
                  </code>
                  , rotating scoped workspace keys, and maintaining regular backups
                  of your Markdown vault and database.
                </p>
              </div>
              <div className="space-y-2">
                <h2 className="text-[15px] font-semibold text-hm-ink">
                  3. Third-Party Services &amp; Clients
                </h2>
                <p>
                  Optional integrations with Cloudflare, Clerk, npm, GitHub, or
                  IDE/CLI MCP clients (Antigravity, Claude Code, Cursor, ZCode,
                  Codex, Gemini CLI, OpenCode) are governed by their respective
                  provider terms and privacy policies.
                </p>
              </div>
              <div className="space-y-2">
                <h2 className="text-[15px] font-semibold text-hm-ink">
                  4. No Warranty (&ldquo;AS IS&rdquo;) &amp; Limitation of Liability
                </h2>
                <p>
                  The software is provided &ldquo;AS IS&rdquo;, without warranty of
                  any kind, express or implied, including but not limited to the
                  warranties of merchantability, fitness for a particular purpose,
                  and noninfringement. In no event shall the authors or copyright
                  holders be liable for any claim, damages, or other liability
                  arising from the use of the software.
                </p>
              </div>
              <div className="space-y-2">
                <h2 className="text-[15px] font-semibold text-hm-ink">
                  5. Contact
                </h2>
                <p>
                  Questions about these terms:{" "}
                  <a
                    href="mailto:contact@pyaephyomaung.dev"
                    className="font-medium text-hm-accent hover:underline"
                  >
                    contact@pyaephyomaung.dev
                  </a>
                </p>
              </div>
            </div>
          )}

          {page === "security" && (
            <div className="rounded-[12px] border border-hm-border bg-hm-surface p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hm-border pb-3">
                <div>
                  <h1 className="text-[20px] font-semibold tracking-tight text-hm-ink">
                    Security Architecture &amp; Disclosure
                  </h1>
                  <p className="mt-0.5 text-[12px] text-hm-ink-muted">
                    Defense-in-depth across MCP, HTTP API, Vault FS, and Browser UI
                  </p>
                </div>
                <Badge tone="accent" className="font-mono text-[11px]">
                  9 Hardened Boundaries
                </Badge>
              </div>
              <p>
                HiveMD is built with fail-closed defaults so local vaults and
                self-hosted team deployments remain isolated against untrusted
                inputs, token leaks, and path-escape attacks. Every trust boundary
                is covered by automated security regression tests:
              </p>
              <ul className="list-disc space-y-2.5 pl-5">
                <li>
                  <strong className="text-hm-ink">1. Fail-Closed Startup:</strong>{" "}
                  Non-loopback hosts (<code className="font-mono">0.0.0.0</code>) or
                  remote databases (<code className="font-mono">d1://</code>,{" "}
                  <code className="font-mono">postgres://</code>) refuse to boot with{" "}
                  <code className="font-mono">AUTH_MODE=local</code>.
                </li>
                <li>
                  <strong className="text-hm-ink">
                    2. Scoped RBAC &amp; Constant-Time Hashing:
                  </strong>{" "}
                  Tokens (<code className="font-mono">admin</code>,{" "}
                  <code className="font-mono">agent</code>,{" "}
                  <code className="font-mono">viewer</code>) are stored as SHA-256
                  hashes and compared in constant time.{" "}
                  <code className="font-mono">agent</code> tokens cannot overwrite{" "}
                  <code className="font-mono">tasks/*.md</code> or delete/rename
                  vault files.
                </li>
                <li>
                  <strong className="text-hm-ink">
                    3. Session Cookies, CSRF &amp; CORS:
                  </strong>{" "}
                  Browser sign-ins issue{" "}
                  <code className="font-mono">HttpOnly; SameSite=Strict</code>{" "}
                  HMAC-signed cookies with <code className="font-mono">Origin</code> /{" "}
                  <code className="font-mono">Sec-Fetch-Site</code> CSRF checks and
                  strict <code className="font-mono">HIVEMARK_CORS_ORIGINS</code>{" "}
                  enforcement.
                </li>
                <li>
                  <strong className="text-hm-ink">
                    4. MCP DNS-Rebinding &amp; Payload Guard:
                  </strong>{" "}
                  Standalone <code className="font-mono">--http</code> validates{" "}
                  <code className="font-mono">Host</code> &amp;{" "}
                  <code className="font-mono">Origin</code> allowlists, requires
                  bearer auth on non-loopback binds, and caps JSON-RPC payloads at
                  1 MB.
                </li>
                <li>
                  <strong className="text-hm-ink">
                    5. Canonical Vault Path Containment:
                  </strong>{" "}
                  Every file read/write resolves through{" "}
                  <code className="font-mono">assertWithinVault</code> to block{" "}
                  <code className="font-mono">..</code> traversal, symlink escapes,
                  and nested dot-folder writes. Task deletions soft-backup to{" "}
                  <code className="font-mono">.hivemark/trash/</code>.
                </li>
                <li>
                  <strong className="text-hm-ink">
                    6. Asset Upload &amp; XSS Hardening:
                  </strong>{" "}
                  Image uploads enforce PNG/JPEG/WebP/GIF magic-byte verification
                  and serve under sandboxed CSP headers; Markdown preview HTML is
                  sanitized via DOMPurify with unsafe URL schemes stripped.
                </li>
                <li>
                  <strong className="text-hm-ink">
                    7. Rate Limiting &amp; Audit Scrubbing:
                  </strong>{" "}
                  Mutation and auth endpoints enforce{" "}
                  <code className="font-mono">429</code> rate limits, and audit
                  logs automatically scrub bearer tokens and secrets.
                </li>
              </ul>
              <div className="rounded-[8px] border border-hm-border bg-hm-subtle/60 p-4 text-[12.5px] space-y-1.5">
                <div>
                  <strong className="text-hm-ink">
                    Responsible Vulnerability Disclosure:
                  </strong>{" "}
                  Please report security issues privately to{" "}
                  <a
                    href="mailto:contact@pyaephyomaung.dev"
                    className="font-medium text-hm-accent hover:underline"
                  >
                    contact@pyaephyomaung.dev
                  </a>{" "}
                  rather than opening a public GitHub issue.
                </div>
                <p className="text-hm-ink-muted">
                  Include the affected HiveMD version, reproduction steps, and
                  potential impact. We aim to acknowledge reports within 48 hours.
                </p>
              </div>
            </div>
          )}
        </article>
      </ScrollArea>
    </div>
  );
}
