import { ArrowRight, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { DocsSectionContent } from "@/components/docs/DocsSectionContent";
import { DOC_SECTIONS, type DocSectionId } from "@/components/docs/docs-sections";
import { Badge } from "@/components/ui/badge";
import { BrandMark } from "@/components/ui/brand-mark";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ThemeToggle } from "@/components/ui/theme-toggle";

export interface DocsPageProps {
  onOpenDashboard: () => void;
  onNavigateLanding: () => void;
  onOpenLegal?: (page: "privacy" | "terms" | "security") => void;
  onOpenChangelog?: () => void;
}

export function DocsPage({
  onOpenDashboard,
  onNavigateLanding,
  onOpenLegal,
  onOpenChangelog,
}: DocsPageProps) {
  const [activeId, setActiveId] = useState<DocSectionId>("quickstart");
  const [filter, setFilter] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const contentWrapperRef = useRef<HTMLDivElement>(null);
  const programmaticScrollUntilRef = useRef(0);

  useEffect(() => {
    const wrapper = contentWrapperRef.current;
    if (!wrapper) return;
    const viewport = wrapper.querySelector(
      "[data-radix-scroll-area-viewport]"
    ) as HTMLElement | null;
    if (!viewport) return;

    const handleScroll = () => {
      if (Date.now() < programmaticScrollUntilRef.current) return;
      const vpTop = viewport.getBoundingClientRect().top;
      let currentId: DocSectionId = DOC_SECTIONS[0]!.id;
      for (const sec of DOC_SECTIONS) {
        const el = document.getElementById(sec.id);
        if (!el) continue;
        const offset = el.getBoundingClientRect().top - vpTop;
        if (offset <= 120) {
          currentId = sec.id;
        }
      }
      setActiveId(currentId);
    };

    viewport.addEventListener("scroll", handleScroll, { passive: true });
    return () => viewport.removeEventListener("scroll", handleScroll);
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

  const handleCopy = (key: string, text: string) => {
    void navigator.clipboard?.writeText(text).catch(() => undefined);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1800);
  };

  const jumpTo = (id: DocSectionId) => {
    setActiveId(id);
    programmaticScrollUntilRef.current = Date.now() + 600;
    const el = document.getElementById(id);
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="flex h-dvh w-screen flex-col overflow-hidden bg-hm-canvas text-hm-ink">
      {/* Top Navbar */}
      <header className="flex h-16 shrink-0 items-center justify-between border-b border-hm-border bg-hm-surface px-6">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onNavigateLanding}
            className="flex items-center gap-2.5 text-[15px] font-medium text-hm-ink cursor-pointer"
          >
            <BrandMark className="h-6 w-6" />
            <span>HiveMD</span>
          </button>
          <Badge tone="neutral" className="font-mono text-[11px]">
            Docs
          </Badge>
        </div>

        <div className="flex items-center gap-2.5">
          <ThemeToggle />
          <Button variant="ghost" size="sm" onClick={onNavigateLanding}>
            Overview
          </Button>
          {onOpenChangelog && (
            <Button variant="ghost" size="sm" onClick={onOpenChangelog}>
              Changelog
            </Button>
          )}
          <Button variant="primary" size="sm" onClick={onOpenDashboard}>
            Open Dashboard
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </header>

      {/* Main Split Layout */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left TOC Sidebar */}
        <aside className="hidden w-[280px] shrink-0 flex-col border-r border-hm-border bg-hm-subtle md:flex">
          <div className="shrink-0 border-b border-hm-border p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-hm-ink-muted" />
              <input
                type="text"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Search docs..."
                className="h-8 w-full rounded-[6px] border border-hm-border bg-hm-surface pl-8 pr-3 text-[13px] text-hm-ink placeholder:text-hm-ink-muted focus:border-hm-accent focus:outline-none"
              />
            </div>
          </div>

          <ScrollArea className="flex-1 min-h-0" viewportClassName="p-3">
            <nav className="space-y-1" aria-label="Documentation chapters">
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
          </ScrollArea>
        </aside>

        {/* Right Documentation Content */}
        <div ref={contentWrapperRef} className="flex min-w-0 flex-1 overflow-hidden">
        <ScrollArea className="flex-1 min-h-0" viewportClassName="p-6 lg:p-10">
          <div className="mx-auto max-w-[820px] space-y-6 pb-12">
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

            <DocsSectionContent copiedKey={copiedKey} onCopy={handleCopy} />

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
          </div>
        </ScrollArea>
        </div>
      </div>
    </div>
  );
}
