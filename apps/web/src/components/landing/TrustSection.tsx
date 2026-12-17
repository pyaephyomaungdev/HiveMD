import { Button } from "@/components/ui/button";
import { SectionHeading, type LegalKind } from "./landing-shared";

export function TrustSection({
  onOpenLegal,
}: {
  onOpenLegal?: (page: LegalKind) => void;
}) {
  const boundaries = [
    {
      boundary: "Startup Policy",
      control:
        "Binding to 0.0.0.0 or a remote database (postgres://, d1://) with AUTH_MODE=local fails closed at startup.",
    },
    {
      boundary: "Scoped RBAC",
      control:
        "admin, agent, and viewer tokens are stored as SHA-256 hashes. Agent keys cannot overwrite tasks/*.md or delete notes.",
    },
    {
      boundary: "Sessions & CSRF",
      control:
        "Browser logins use HttpOnly; SameSite=Strict HMAC cookies with Origin and Sec-Fetch-Site checks on mutations.",
    },
    {
      boundary: "MCP & Assets",
      control:
        "Host/Origin allowlists block DNS rebinding, JSON-RPC is capped at 1 MB, and uploads check binary image magic bytes.",
    },
    {
      boundary: "Privacy",
      control:
        "Zero telemetry or analytics in Personal Mode. Team Mode runs exclusively inside your own Cloudflare or Postgres account.",
    },
  ];

  return (
    <section
      id="trust"
      className="scroll-mt-16 border-y border-hm-border bg-hm-surface py-20"
    >
      <div className="mx-auto max-w-[1160px] px-6">
        <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
          <SectionHeading
            title="Your notes never leave your machine unless you say so."
            subtitle="Every trust boundary is enforced in code and covered by automated security regression tests."
          />
          {onOpenLegal && (
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onOpenLegal("security")}
              >
                Security
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onOpenLegal("privacy")}
              >
                Privacy Policy
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onOpenLegal("terms")}
              >
                Terms
              </Button>
            </div>
          )}
        </div>

        <dl className="mt-10 divide-y divide-hm-border border-y border-hm-border">
          {boundaries.map((row) => (
            <div
              key={row.boundary}
              className="grid gap-2 py-4 sm:grid-cols-[200px_1fr] sm:items-baseline sm:gap-8"
            >
              <dt className="font-mono text-[12.5px] font-semibold text-hm-ink">
                {row.boundary}
              </dt>
              <dd className="text-[13.5px] leading-[1.6] text-hm-ink-muted">
                {row.control}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
