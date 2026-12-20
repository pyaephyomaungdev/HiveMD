import { Suspense, lazy, useEffect, useRef, useState, type ReactNode } from "react";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { ScrollArea } from "@/components/ui/scroll-area";
import { dashboardPath, parseDashboardRoute } from "@/lib/dashboard-route";
import { runViewTransition } from "@/lib/view-transition";
import { LandingPage } from "@/pages/LandingPage";
import type { LegalPageKind } from "@/pages/LegalPage";

const DashboardPage = lazy(() =>
  import("@/pages/DashboardPage").then((m) => ({ default: m.DashboardPage }))
);
const DocsPage = lazy(() =>
  import("@/pages/DocsPage").then((m) => ({ default: m.DocsPage }))
);
const ChangelogPage = lazy(() =>
  import("@/pages/ChangelogPage").then((m) => ({ default: m.ChangelogPage }))
);
const LegalPage = lazy(() =>
  import("@/pages/LegalPage").then((m) => ({ default: m.LegalPage }))
);

type AppRoute = "landing" | "app" | "docs" | "changelog" | LegalPageKind;

function appRoute(path: string): AppRoute {
  const firstSegment = path.split(/[/?]/)[1];
  if (firstSegment === "app" || firstSegment === "docs" || firstSegment === "changelog" ||
    firstSegment === "privacy" || firstSegment === "terms" || firstSegment === "security") return firstSegment;
  return "landing";
}

const readPath = () => window.location.pathname + window.location.search;

export function App() {
  const [path, setPath] = useState(readPath);
  const route = appRoute(path);
  const dashboard = parseDashboardRoute(path);
  const pageBodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onPopState = () => {
      setPath(readPath());
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    const titles: Partial<Record<AppRoute, string>> = {
      app: "Dashboard", docs: "Documentation", changelog: "Changelog",
      privacy: "Privacy Policy", terms: "Terms & Conditions", security: "Security",
    };
    const title = titles[route];
    document.title = title ? `${title} · HiveMD` : "HiveMD · Markdown workspace for coding agents";
  }, [route]);

  const navigatePath = (targetPath: string, focus?: string) => {
    if (readPath() === targetPath) return;
    window.history.pushState({}, "", targetPath);
    const update = () => {
      const pageBody = pageBodyRef.current;
      if (pageBody?.scrollTop) pageBody.scrollTo({ top: 0, behavior: "instant" });
      setPath(targetPath);
    };
    if (focus || appRoute(targetPath) !== route) runViewTransition(update, focus);
    else update();
  };

  const navigate = (nextRoute: AppRoute) => navigatePath(
    nextRoute === "landing" ? "/" : `/${nextRoute}`,
    nextRoute === "app" ? "dashboard-view-heading" : undefined
  );

  if (route === "app") {
    return (
      <Suspense fallback={<div className="min-h-screen bg-hm-canvas" />}>
        <DashboardPage
          route={dashboard}
          onNavigateDashboard={(next) => navigatePath(dashboardPath(next),
            next.tab !== dashboard.tab ? "dashboard-view-heading" : undefined)}
          onNavigateLanding={() => navigate("landing")}
          onOpenDocs={() => navigate("docs")}
        />
      </Suspense>
    );
  }

  const headerPage = route === "docs" || route === "changelog" || route === "landing" ? route : "legal";
  let page: ReactNode;
  if (route === "docs") {
    page = <DocsPage onOpenLegal={(page) => navigate(page)} />;
  } else if (route === "changelog") {
    page = <ChangelogPage />;
  } else if (route === "privacy" || route === "terms" || route === "security") {
    page = <LegalPage page={route} onSelectPage={(page) => navigate(page)} />;
  } else {
    page = (
      <LandingPage
        onOpenDashboard={() => navigate("app")}
        onOpenDocs={() => navigate("docs")}
        onOpenLegal={(page) => navigate(page)}
        onOpenChangelog={() => navigate("changelog")}
      />
    );
  }

  return (
    <div className="fixed inset-0 overflow-hidden bg-hm-canvas pt-16 text-hm-ink">
      <SiteHeader key={headerPage} page={headerPage} onNavigate={navigate} />
      <ScrollArea
        type="auto"
        className="h-full"
        viewportRef={pageBodyRef}
        viewportClassName="overscroll-y-contain scroll-smooth motion-reduce:scroll-auto"
        viewportProps={{
          id: "site-page-body",
          role: "region",
          "aria-label": "Page content",
          tabIndex: 0,
        }}
      >
        <Suspense fallback={null}>{page}</Suspense>
      </ScrollArea>
    </div>
  );
}
