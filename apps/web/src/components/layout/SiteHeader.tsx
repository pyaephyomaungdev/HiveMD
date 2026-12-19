import { ArrowRight, Menu } from "lucide-react";
import type { MouseEvent } from "react";
import { BrandMark } from "@/components/ui/brand-mark";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { IS_DEMO_SITE, WORKSPACE_LABEL } from "@/data/site";

type HeaderRoute = "landing" | "docs" | "changelog" | "app";

interface SiteHeaderProps {
  page: Exclude<HeaderRoute, "app"> | "legal";
  onNavigate: (route: HeaderRoute) => void;
}

export function SiteHeader({ page, onNavigate }: SiteHeaderProps) {
  const links: Array<{ href: string; label: string; route?: HeaderRoute }> = [
    ...(page === "landing" ? [
      { href: "#features", label: "Features" },
      { href: "#architecture", label: "Architecture" },
      { href: "#how-it-works", label: "Setup" },
      { href: "#modes", label: "Personal & Team" },
      { href: "#faq", label: "FAQ" },
    ] : [{ href: "/", label: "Overview", route: "landing" as const }]),
    { href: "/docs", label: "Docs", route: "docs" },
    { href: "/changelog", label: "Changelog", route: "changelog" },
  ];

  const follow = (event: MouseEvent<HTMLAnchorElement>, route?: HeaderRoute) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const menu = event.currentTarget.closest("details");
    menu?.removeAttribute("open");
    if (!route) {
      menu?.querySelector("summary")?.focus();
      return;
    }
    event.preventDefault();
    if (route !== page) onNavigate(route);
    else menu?.querySelector("summary")?.focus();
  };

  const navigation = (mobile: boolean) => links.map(({ href, label, route }) => (
    <a
      key={href}
      href={href}
      aria-current={route === page ? "page" : undefined}
      onClick={(event) => follow(event, route)}
      className={mobile
        ? "block rounded-md px-3 py-2.5 text-sm text-hm-ink-muted hover:bg-hm-subtle aria-[current=page]:bg-hm-subtle aria-[current=page]:text-hm-ink"
        : "whitespace-nowrap text-sm text-hm-ink-muted hover:text-hm-ink aria-[current=page]:font-semibold aria-[current=page]:text-hm-ink"}
    >
      {label}
    </a>
  ));

  return (
    <header className="fixed inset-x-0 top-0 z-40 h-16 border-b border-hm-border bg-hm-surface">
      <div className="mx-auto flex h-full max-w-[1160px] items-center justify-between gap-2 px-3 sm:gap-4 sm:px-6">
        <a href="/" onClick={(event) => follow(event, "landing")} className="flex shrink-0 items-center gap-2 text-[15px] font-semibold text-hm-ink">
          <BrandMark className="h-6 w-6" />
          HiveMD
        </a>
        <nav aria-label="Site navigation" className="hidden items-center gap-4 lg:flex xl:gap-6">
          {navigation(false)}
        </nav>
        <div className="flex shrink-0 items-center gap-2">
          <ThemeToggle />
          <a
            href="/app"
            onClick={(event) => follow(event, "app")}
            aria-label={WORKSPACE_LABEL}
            className="inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-md bg-hm-action px-3 text-[13px] font-medium text-white hover:bg-hm-action-hover"
          >
            <span className="sm:hidden">{IS_DEMO_SITE ? "Try Demo" : "Dashboard"}</span>
            <span className="hidden sm:inline">{WORKSPACE_LABEL}</span>
            <ArrowRight className="hidden h-4 w-4 sm:block" aria-hidden="true" />
          </a>
          <details
            className="relative lg:hidden"
            onKeyDown={(event) => {
              if (event.key !== "Escape" || !event.currentTarget.open) return;
              event.currentTarget.open = false;
              event.currentTarget.querySelector("summary")?.focus();
            }}
          >
            <summary className="flex h-9 w-9 cursor-pointer list-none items-center justify-center rounded-md border border-hm-border text-hm-ink-muted hover:bg-hm-subtle [&::-webkit-details-marker]:hidden" aria-label="Site menu">
              <Menu className="h-4 w-4" aria-hidden="true" />
            </summary>
            <nav aria-label="Mobile site navigation" className="absolute right-0 top-full mt-2 w-48 rounded-lg border border-hm-border bg-hm-surface p-1.5">
              {navigation(true)}
            </nav>
          </details>
        </div>
      </div>
    </header>
  );
}
