import { ArrowRight, Check, HardDrive, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { SectionHeading } from "./landing-shared";

export function ModesSection({
  onOpenDocs,
}: {
  onOpenDocs?: () => void;
}) {
  const personal = [
    "Offline SQLite WAL at <vault>/.hivemark/hivemark.db",
    "No login, no .env, no cloud account",
    "Atomic locks for agents on the same machine",
    "Stdio MCP — IDEs launch HiveMD on demand",
  ];
  const team = [
    "Cloudflare Workers + D1 on the free tier ($0/mo), or Docker + Postgres",
    "Scoped admin / agent / viewer tokens with live revocation",
    "Remote /api/mcp for every teammate's IDE",
    "Git-synced vault + shared D1 locks also supported",
  ];

  return (
    <section
      id="modes"
      className="scroll-mt-16 mx-auto max-w-[1160px] px-6 py-20"
    >
      <SectionHeading
        title="Start solo. Switch to a team lane only when you need it."
        subtitle="Team infrastructure stays strictly opt-in. Personal Mode never asks for credentials or cloud bindings."
      />

      <div className="mt-10 grid gap-6 lg:grid-cols-2">
        <article className="flex flex-col justify-between rounded-[8px] border border-hm-border bg-hm-surface p-6">
          <div>
            <div className="flex items-center justify-between border-b border-hm-border pb-4">
              <div className="flex items-center gap-2.5">
                <HardDrive className="h-4 w-4 text-hm-accent" />
                <h3 className="text-[16.5px] font-semibold tracking-tight text-hm-ink">
                  Personal Mode
                </h3>
              </div>
              <Badge tone="accent">Default · SQLite WAL</Badge>
            </div>
            <ul className="mt-5 space-y-2.5">
              {personal.map((item) => (
                <li
                  key={item}
                  className="flex items-start gap-2.5 text-[13.5px] text-hm-ink"
                >
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-hm-accent" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
          <code className="mt-6 block rounded-[6px] border border-hm-border bg-hm-canvas px-3 py-2 font-mono text-[12px] text-hm-ink">
            $ pnpm run setup:personal
          </code>
        </article>

        <article className="flex flex-col justify-between rounded-[8px] border border-hm-border bg-hm-surface p-6">
          <div>
            <div className="flex items-center justify-between border-b border-hm-border pb-4">
              <div className="flex items-center gap-2.5">
                <Users className="h-4 w-4 text-hm-cobalt" />
                <h3 className="text-[16.5px] font-semibold tracking-tight text-hm-ink">
                  Team Mode
                </h3>
              </div>
              <Badge tone="cobalt">Opt-in · D1 / Postgres</Badge>
            </div>
            <ul className="mt-5 space-y-2.5">
              {team.map((item) => (
                <li
                  key={item}
                  className="flex items-start gap-2.5 text-[13.5px] text-hm-ink"
                >
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-hm-cobalt" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
            <code className="rounded-[6px] border border-hm-border bg-hm-canvas px-3 py-2 font-mono text-[12px] text-hm-ink">
              $ pnpm run setup:cloudflare
            </code>
            {onOpenDocs && (
              <button
                type="button"
                onClick={onOpenDocs}
                className="inline-flex items-center gap-1 text-[13px] font-medium text-hm-accent hover:underline cursor-pointer"
              >
                Team setup guide
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </article>
      </div>
    </section>
  );
}

/** Hairline Security & Privacy specification ledger (replaces 3-col trust cards). */
