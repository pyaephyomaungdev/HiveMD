import { Coffee, Heart } from "lucide-react";
import { BrandMark } from "@/components/ui/brand-mark";
import type { LegalKind } from "./landing-shared";

export function LandingFooter({
  onOpenDocs,
  onOpenLegal,
  onOpenChangelog,
}: {
  onOpenDocs?: () => void;
  onOpenLegal?: (page: LegalKind) => void;
  onOpenChangelog?: () => void;
}) {
  const linkClass = "hover:text-hm-ink cursor-pointer transition-colors";
  return (
    <footer className="relative overflow-hidden border-t border-hm-border bg-hm-canvas">
      <div className="relative z-10 mx-auto max-w-[1160px] px-6 pt-12 pb-6">
        <div className="grid gap-10 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
          <div className="max-w-[34ch]">
            <div className="flex items-center gap-2.5 text-[15px] font-semibold text-hm-ink">
              <BrandMark className="h-6 w-6" />
              HiveMD
            </div>
            <p className="mt-3 text-[13px] leading-[1.6] text-hm-ink-muted">
              Built-in Markdown vault and multi-agent MCP coordinator for
              Antigravity, Claude Code, Codex, Cursor, Gemini CLI, OpenCode, and
              ZCode.
            </p>
          </div>

          <nav
            aria-label="Product"
            className="space-y-2.5 text-[13px] text-hm-ink-muted"
          >
            <div className="text-[12px] font-medium text-hm-ink">
              Product
            </div>
            <a href="#features" className={`block ${linkClass}`}>
              Features
            </a>
            <a href="#modes" className={`block ${linkClass}`}>
              Personal &amp; Team
            </a>
            <a href="#faq" className={`block ${linkClass}`}>
              FAQ
            </a>
            {onOpenDocs && (
              <button
                type="button"
                onClick={onOpenDocs}
                className={`block ${linkClass}`}
              >
                Documentation
              </button>
            )}
            {onOpenChangelog && (
              <button
                type="button"
                onClick={onOpenChangelog}
                className={`block ${linkClass}`}
              >
                Changelog
              </button>
            )}
          </nav>

          <nav
            aria-label="Trust"
            className="space-y-2.5 text-[13px] text-hm-ink-muted"
          >
            <div className="text-[12px] font-medium text-hm-ink">
              Trust
            </div>
            {onOpenLegal && (
              <>
                <button
                  type="button"
                  onClick={() => onOpenLegal("security")}
                  className={`block ${linkClass}`}
                >
                  Security
                </button>
                <button
                  type="button"
                  onClick={() => onOpenLegal("privacy")}
                  className={`block ${linkClass}`}
                >
                  Privacy Policy
                </button>
                <button
                  type="button"
                  onClick={() => onOpenLegal("terms")}
                  className={`block ${linkClass}`}
                >
                  Terms &amp; Conditions
                </button>
              </>
            )}
          </nav>

          <nav
            aria-label="Community"
            className="space-y-2.5 text-[13px] text-hm-ink-muted"
          >
            <div className="text-[12px] font-medium text-hm-ink">
              Community
            </div>
            <a
              href="https://github.com/pyaephyomaungdev/HiveMD"
              target="_blank"
              rel="noopener noreferrer"
              className={`block ${linkClass}`}
            >
              GitHub
            </a>
            <a
              href="https://pyaephyomaung.dev"
              target="_blank"
              rel="noopener noreferrer"
              className={`block ${linkClass}`}
            >
              pyaephyomaung.dev
            </a>
          </nav>
        </div>

        <div className="mt-10 flex flex-col items-center sm:items-start justify-between gap-3 border-t border-hm-border pt-6 text-[13px] text-hm-ink-muted sm:flex-row sm:items-center">
          <span>MIT License · © 2026 Pyae Phyo Maung</span>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href="https://github.com/sponsors/pyaephyomaungdev"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-hm-border bg-hm-surface px-3 text-[12px] font-medium text-hm-ink transition-colors hover:border-hm-border-strong hover:bg-hm-subtle"
            >
              <Heart className="h-3.5 w-3.5 text-hm-ink-muted" />
              Sponsor
            </a>
            <a
              href="https://www.buymeacoffee.com/pyaephyomaa"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-hm-border bg-hm-surface px-3 text-[12px] font-medium text-hm-ink transition-colors hover:border-hm-border-strong hover:bg-hm-subtle"
            >
              <Coffee className="h-3.5 w-3.5 text-hm-ink-muted" />
              Buy Me a Coffee
            </a>
          </div>
        </div>
      </div>

      <div
        aria-hidden="true"
        className="pointer-events-none select-none overflow-hidden px-6 pt-4 text-center"
        style={{
          maskImage:
            "linear-gradient(to bottom, rgba(0, 0, 0, 0.92) 0%, rgba(0, 0, 0, 0.35) 60%, transparent 100%)",
          WebkitMaskImage:
            "linear-gradient(to bottom, rgba(0, 0, 0, 0.92) 0%, rgba(0, 0, 0, 0.35) 60%, transparent 100%)",
        }}
      >
        <div className="mx-auto mb-0 sm:-mb-2 max-w-[1160px] whitespace-nowrap text-[clamp(1.55rem,7.6vw,6.85rem)] font-medium leading-[0.9] tracking-[-0.03em] text-hm-ink/[0.13]">
          Pyae Phyo Maung
        </div>
      </div>
    </footer>
  );
}
