import { ArrowRight } from "lucide-react";
import { BrandMark } from "@/components/ui/brand-mark";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import {
  CHANGE_KIND_LABEL,
  CHANGELOG,
  formatReleaseDate,
  splitInlineCode,
  type ChangeKind,
  type ChangelogRelease,
} from "@/data/changelog";

export interface ChangelogPageProps {
  onOpenDocs: () => void;
  onOpenDashboard: () => void;
  onNavigateLanding: () => void;
}

const KIND_ORDER: ChangeKind[] = ["added", "changed", "fixed"];

function InlineText({ text }: { text: string }) {
  return (
    <>
      {splitInlineCode(text).map((part, index) =>
        part.code ? (
          <code
            key={index}
            className="rounded-[4px] bg-hm-subtle px-1 py-px font-mono text-[12px] text-hm-ink"
          >
            {part.value}
          </code>
        ) : (
          <span key={index}>{part.value}</span>
        )
      )}
    </>
  );
}

function ReleaseEntry({ release, isLatest }: { release: ChangelogRelease; isLatest: boolean }) {
  const anchor = release.version === "unreleased" ? "unreleased" : `v${release.version}`;
  const versionLabel = release.version === "unreleased" ? "Unreleased" : `v${release.version}`;

  return (
    <article
      id={anchor}
      aria-labelledby={`${anchor}-title`}
      className="relative grid scroll-mt-24 gap-x-10 gap-y-3 pb-12 pl-8 md:grid-cols-[160px_1fr] md:pl-0"
    >
      {/* Rail dot: one commit on the release line. */}
      <span
        aria-hidden="true"
        className={`absolute left-[3px] top-[7px] h-[9px] w-[9px] rounded-full border md:left-[175px] ${
          isLatest
            ? "border-hm-accent bg-hm-accent"
            : "border-hm-border-strong bg-hm-canvas"
        }`}
      />

      <div className="flex items-baseline gap-3 md:flex-col md:gap-1">
        <a
          href={`#${anchor}`}
          className="font-mono text-[13px] font-medium text-hm-ink tabular-nums hover:text-hm-accent"
        >
          {versionLabel}
        </a>
        <span className="font-mono text-[12px] text-hm-ink-muted tabular-nums">
          {formatReleaseDate(release.date)}
        </span>
      </div>

      <div className="min-w-0 md:pl-8">
        <h2
          id={`${anchor}-title`}
          className="text-[18px] font-medium leading-[1.35] text-hm-ink"
        >
          {release.title}
        </h2>

        <div className="mt-4 space-y-5">
          {KIND_ORDER.map((kind) => {
            const items = release.changes.filter((change) => change.kind === kind);
            if (items.length === 0) return null;
            return (
              <section key={kind} aria-label={CHANGE_KIND_LABEL[kind]}>
                <h3 className="text-[12px] font-medium text-hm-ink-muted">
                  {CHANGE_KIND_LABEL[kind]}
                </h3>
                <ul className="mt-2 space-y-2">
                  {items.map((change, index) => (
                    <li
                      key={index}
                      className="relative pl-4 text-[14px] leading-[1.6] text-hm-ink"
                    >
                      <span
                        aria-hidden="true"
                        className="absolute left-0 top-[10px] h-px w-2 bg-hm-border-strong"
                      />
                      <InlineText text={change.text} />
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      </div>
    </article>
  );
}

export function ChangelogPage({
  onOpenDocs,
  onOpenDashboard,
  onNavigateLanding,
}: ChangelogPageProps) {
  return (
    <div className="min-h-dvh bg-hm-canvas text-hm-ink">
      <header className="sticky top-0 z-10 border-b border-hm-border bg-hm-canvas/95 backdrop-saturate-150">
        <div className="mx-auto flex h-16 max-w-[1160px] items-center justify-between px-6">
          <button
            type="button"
            onClick={onNavigateLanding}
            className="flex cursor-pointer items-center gap-2.5 text-[15px] font-semibold text-hm-ink"
          >
            <BrandMark className="h-6 w-6" />
            <span>HiveMD</span>
          </button>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Button variant="ghost" size="sm" onClick={onOpenDocs} className="hidden sm:inline-flex">
              Docs
            </Button>
            <Button variant="primary" size="sm" onClick={onOpenDashboard} className="whitespace-nowrap">
              Open Dashboard
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[880px] px-6 pb-24 pt-16">
        <div className="md:pl-[232px]">
          <h1
            id="changelog-title"
            className="text-[32px] font-medium leading-[1.15] tracking-[-0.01em] text-hm-ink"
          >
            Changelog
          </h1>
          <p className="mt-3 max-w-[56ch] text-[15px] leading-[1.6] text-hm-ink-muted">
            What changed in each HiveMD release, newest first. Tagged releases
            are on{" "}
            <a
              href="https://github.com/pyaephyomaungdev/HiveMD/releases"
              target="_blank"
              rel="noopener noreferrer"
              className="text-hm-ink underline decoration-hm-border-strong underline-offset-4 hover:decoration-hm-ink"
            >
              GitHub
            </a>{" "}
            and npm.
          </p>
        </div>

        <div className="relative mt-12">
          {/* The release line the commit dots sit on. */}
          <span
            aria-hidden="true"
            className="absolute bottom-12 left-[7px] top-2 w-px bg-hm-border md:left-[179px]"
          />
          {CHANGELOG.map((release, index) => (
            <ReleaseEntry key={release.version} release={release} isLatest={index === 0} />
          ))}
        </div>
      </main>
    </div>
  );
}
