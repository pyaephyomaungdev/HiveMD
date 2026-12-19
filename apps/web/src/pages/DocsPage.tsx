import { Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { DocsSectionContent } from "@/components/docs/DocsSectionContent";
import { DOC_SECTIONS, type DocSectionId } from "@/components/docs/docs-sections";

export interface DocsPageProps {
  onOpenLegal?: (page: "privacy" | "terms" | "security") => void;
}

export function DocsPage({
  onOpenLegal,
}: DocsPageProps) {
  const [activeId, setActiveId] = useState<DocSectionId>("quickstart");
  const [filter, setFilter] = useState("");
  const mainRef = useRef<HTMLElement>(null);
  const programmaticScrollUntilRef = useRef(0);

  useEffect(() => {
    const pageBody = mainRef.current?.closest("#site-page-body");
    if (!pageBody) return;
    const handleScroll = () => {
      if (Date.now() < programmaticScrollUntilRef.current) return;
      const bodyTop = pageBody.getBoundingClientRect().top;
      let currentId: DocSectionId = DOC_SECTIONS[0]!.id;
      for (const sec of DOC_SECTIONS) {
        const el = document.getElementById(sec.id);
        if (!el) continue;
        if (el.getBoundingClientRect().top <= bodyTop + 96) {
          currentId = sec.id;
        }
      }
      setActiveId(currentId);
    };

    handleScroll();
    pageBody.addEventListener("scroll", handleScroll, { passive: true });
    return () => pageBody.removeEventListener("scroll", handleScroll);
  }, []);

  const filteredSections = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return DOC_SECTIONS;
    return DOC_SECTIONS.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.subtitle.toLowerCase().includes(q) ||
        s.keywords.includes(q)
    );
  }, [filter]);

  const jumpTo = (id: DocSectionId) => {
    setActiveId(id);
    programmaticScrollUntilRef.current = Date.now() + 600;
    const el = document.getElementById(id);
    el?.scrollIntoView({ block: "start" });
  };

  return (
    <div className="mx-auto flex w-full max-w-[1160px] items-start gap-4 md:px-4 lg:gap-8 lg:px-6">
      <aside className="hidden w-56 shrink-0 flex-col md:mt-6 md:flex lg:w-64 [@media(min-height:680px)]:sticky [@media(min-height:680px)]:top-4">
        <div className="shrink-0 border-b border-hm-border p-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-hm-ink-muted" />
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Search docs..."
              aria-label="Search docs"
              className="h-8 w-full rounded-[6px] border border-hm-border bg-hm-surface pl-8 pr-3 text-[13px] text-hm-ink placeholder:text-hm-ink-muted focus:border-hm-accent focus:outline-none"
            />
          </div>
        </div>

        <nav className="space-y-1 px-3 pt-3" aria-label="Documentation chapters">
            {filteredSections.map((sec) => {
              const Icon = sec.icon;
              const active = activeId === sec.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => jumpTo(sec.id)}
                  className={`flex w-full items-start gap-2.5 rounded-[8px] px-3 py-2 text-left transition-colors cursor-pointer ${
                    active
                      ? "border border-hm-border bg-hm-surface text-hm-ink"
                      : "border border-transparent text-hm-ink-muted hover:bg-hm-surface/60 hover:text-hm-ink"
                  }`}
                >
                  <Icon
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      active ? "text-hm-accent" : "text-hm-ink-muted"
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="truncate text-[13px] font-medium">
                      {sec.title}
                    </div>
                    <div className="truncate text-[11px] text-hm-ink-muted">
                      {sec.subtitle}
                    </div>
                  </div>
                </button>
              );
            })}
          </nav>
      </aside>

    <main ref={mainRef} className="mx-auto min-w-0 max-w-[820px] flex-1 space-y-6 px-4 pt-6 pb-12 sm:px-6 lg:pt-10">
      <h1 className="text-2xl font-medium text-hm-ink">Documentation</h1>
      {/* Mobile Section Pills */}
      <div className="flex flex-wrap gap-1.5 md:hidden">
        {DOC_SECTIONS.map((sec) => (
          <button
            key={sec.id}
            type="button"
            onClick={() => jumpTo(sec.id)}
            className={`rounded-[6px] border px-2.5 py-1 text-[12px] font-medium cursor-pointer ${
              activeId === sec.id
                ? "border-hm-accent bg-hm-accent/10 text-hm-ink"
                : "border-hm-border bg-hm-surface text-hm-ink-muted"
            }`}
          >
            {sec.title}
          </button>
        ))}
      </div>

      <DocsSectionContent />

      {onOpenLegal && (
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-hm-border pt-6 text-[13px] text-hm-ink-muted">
          <span>HiveMD Documentation · Open Source (MIT)</span>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => onOpenLegal("security")}
              className="hover:text-hm-ink cursor-pointer"
            >
              Security
            </button>
            <button
              type="button"
              onClick={() => onOpenLegal("privacy")}
              className="hover:text-hm-ink cursor-pointer"
            >
              Privacy Policy
            </button>
            <button
              type="button"
              onClick={() => onOpenLegal("terms")}
              className="hover:text-hm-ink cursor-pointer"
            >
              Terms &amp; Conditions
            </button>
          </div>
        </footer>
      )}
    </main>
    </div>
  );
}
