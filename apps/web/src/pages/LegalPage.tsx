import { ArrowRight, FileText, Lock, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { BrandMark } from "@/components/ui/brand-mark";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";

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
                <h1 className="text-[20px] font-semibold tracking-tight text-hm-ink">
                  Privacy Policy
                </h1>
                <Badge tone="accent" className="font-mono text-[11px]">
                  Zero Telemetry
                </Badge>
              </div>
              <p>
                HiveMD is local-first, open-source software. We do not operate a
                centralized tracking server, and we never collect analytics,
                telemetry, vault contents, or API tokens.
              </p>
              <div className="space-y-2">
                <h2 className="text-[15px] font-semibold text-hm-ink">
                  1. Personal Mode (Default)
                </h2>
                <p>
                  All Markdown notes, task locks, and graph edges remain strictly on
                  your local machine inside{" "}
                  <code className="font-mono text-hm-ink">
                    &lt;vault&gt;/.hivemark/hivemark.db
                  </code>
                  . The only optional outbound request is the 24-hour public model
                  pricing catalog sync (OpenRouter / LiteLLM), which can be disabled
                  anytime with{" "}
                  <code className="font-mono text-hm-ink">
                    HIVEMARK_SKIP_REMOTE_MODEL_SYNC=true
                  </code>
                  .
                </p>
              </div>
              <div className="space-y-2">
                <h2 className="text-[15px] font-semibold text-hm-ink">
                  2. Team Mode (Self-Hosted / Cloudflare D1)
                </h2>
                <p>
                  When you opt into Team Mode, data is stored exclusively inside your
                  own Cloudflare account (D1/R2) or your own PostgreSQL database.
                  Authentication cookies use{" "}
                  <code className="font-mono text-hm-ink">
                    HttpOnly; SameSite=Strict
                  </code>{" "}
                  flags solely for session verification.
                </p>
              </div>
              <div className="space-y-2">
                <h2 className="text-[15px] font-semibold text-hm-ink">
                  3. Contact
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
                <h1 className="text-[20px] font-semibold tracking-tight text-hm-ink">
                  Terms &amp; Conditions
                </h1>
                <Badge tone="neutral" className="font-mono text-[11px]">
                  MIT License
                </Badge>
              </div>
              <p>
                HiveMD is licensed under the MIT License (Copyright © 2026 Pyae Phyo
                Maung). You are free to use, modify, self-host, and distribute the
                software for personal or commercial team workflows.
              </p>
              <div className="space-y-2">
                <h2 className="text-[15px] font-semibold text-hm-ink">
                  1. No Warranty (&ldquo;AS IS&rdquo;)
                </h2>
                <p>
                  The software is provided &ldquo;AS IS&rdquo;, without warranty of
                  any kind, express or implied, including but not limited to the
                  warranties of merchantability or fitness for a particular purpose.
                </p>
              </div>
              <div className="space-y-2">
                <h2 className="text-[15px] font-semibold text-hm-ink">
                  2. Self-Hosted Credentials &amp; Backups
                </h2>
                <p>
                  When deploying Team Mode to Cloudflare Workers, D1, R2, or Docker
                  PostgreSQL, you are responsible for safeguarding your{" "}
                  <code className="font-mono text-hm-ink">HIVEMARK_ADMIN_TOKEN</code>,
                  rotating scoped workspace keys, and maintaining backups of your
                  Markdown vault and database.
                </p>
              </div>
              <div className="space-y-2">
                <h2 className="text-[15px] font-semibold text-hm-ink">
                  3. Third-Party Services
                </h2>
                <p>
                  Optional integrations with Cloudflare, Clerk, or IDE MCP clients
                  (Antigravity, Claude Code, Cursor, ZCode) are governed by their
                  respective provider terms.
                </p>
              </div>
            </div>
          )}

          {page === "security" && (
            <div className="rounded-[12px] border border-hm-border bg-hm-surface p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hm-border pb-3">
                <h1 className="text-[20px] font-semibold tracking-tight text-hm-ink">
                  Security Architecture &amp; Disclosure
                </h1>
                <Badge tone="accent" className="font-mono text-[11px]">
                  9 Hardened Boundaries
                </Badge>
              </div>
              <p>
                Every trust boundary in HiveMD is audited and covered by automated
                security regression tests:
              </p>
              <ul className="list-disc space-y-2 pl-5">
                <li>
                  <strong className="text-hm-ink">Fail-Closed Startup:</strong>{" "}
                  Non-loopback hosts (<code className="font-mono">0.0.0.0</code>) or
                  remote databases (<code className="font-mono">d1://</code>,{" "}
                  <code className="font-mono">postgres://</code>) refuse to boot with{" "}
                  <code className="font-mono">AUTH_MODE=local</code>.
                </li>
                <li>
                  <strong className="text-hm-ink">Scoped RBAC &amp; Hashing:</strong>{" "}
                  Tokens (<code className="font-mono">admin</code>,{" "}
                  <code className="font-mono">agent</code>,{" "}
                  <code className="font-mono">viewer</code>) are stored as SHA-256
                  hashes and compared in constant time. <code className="font-mono">agent</code>{" "}
                  tokens cannot overwrite <code className="font-mono">tasks/*.md</code>{" "}
                  or delete/rename vault files.
                </li>
                <li>
                  <strong className="text-hm-ink">Session Cookies &amp; CSRF:</strong>{" "}
                  Browser sign-ins issue{" "}
                  <code className="font-mono">HttpOnly; SameSite=Strict</code>{" "}
                  HMAC-signed cookies with <code className="font-mono">Origin</code> /{" "}
                  <code className="font-mono">Sec-Fetch-Site</code> CSRF checks.
                </li>
                <li>
                  <strong className="text-hm-ink">MCP DNS-Rebinding Guard:</strong>{" "}
                  Standalone <code className="font-mono">--http</code> validates{" "}
                  <code className="font-mono">Host</code> &amp;{" "}
                  <code className="font-mono">Origin</code> allowlists and caps
                  JSON-RPC payloads at 1 MB.
                </li>
                <li>
                  <strong className="text-hm-ink">Vault &amp; Asset Guards:</strong>{" "}
                  Path traversal &amp; nested dot-folder blocking, PNG/JPEG/WebP/GIF
                  magic-byte verification, sandboxed asset CSP, XSS URL sanitization,{" "}
                  <code className="font-mono">429</code> rate limiting, and audit log
                  secret scrubbing.
                </li>
              </ul>
              <div className="rounded-[8px] border border-hm-border bg-hm-subtle/60 p-4 text-[12.5px]">
                <strong className="text-hm-ink">Report a Vulnerability:</strong>{" "}
                Please report security issues privately to{" "}
                <a
                  href="mailto:contact@pyaephyomaung.dev"
                  className="font-medium text-hm-accent hover:underline"
                >
                  contact@pyaephyomaung.dev
                </a>{" "}
                rather than opening a public GitHub issue.
              </div>
            </div>
          )}
        </article>
      </ScrollArea>
    </div>
  );
}
