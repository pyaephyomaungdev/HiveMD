import { Suspense, lazy, useEffect, useRef, useState, type ReactNode } from "react";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { ScrollArea } from "@/components/ui/scroll-area";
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

function getRouteFromLocation(): AppRoute {
  const path = window.location.pathname;
  if (path.startsWith("/app")) return "app";
  if (path.startsWith("/docs")) return "docs";
  if (path.startsWith("/changelog")) return "changelog";
  if (path.startsWith("/privacy")) return "privacy";
  if (path.startsWith("/terms")) return "terms";
  if (path.startsWith("/security")) return "security";
  return "landing";
}

export function App() {
  const [route, setRoute] = useState<AppRoute>(getRouteFromLocation);
  const pageBodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onPopState = () => {
      setRoute(getRouteFromLocation());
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

  const navigate = (nextRoute: AppRoute) => {
    const targetPath = nextRoute === "landing" ? "/" : `/${nextRoute}`;
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, "", targetPath);
    }
    runViewTransition(
      () => {
        const pageBody = pageBodyRef.current;
        if (pageBody?.scrollTop) pageBody.scrollTo({ top: 0, behavior: "instant" });
        setRoute(nextRoute);
      },
      nextRoute === "app" ? "dashboard-view-heading" : undefined
    );
  };

  if (route === "app") {
    return (
      <Suspense fallback={<div className="min-h-screen bg-hm-canvas" />}>
        <DashboardPage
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
