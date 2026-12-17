import { Suspense, lazy, useEffect, useState } from "react";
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

  useEffect(() => {
    const onPopState = () => {
      setRoute(getRouteFromLocation());
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const navigate = (nextRoute: AppRoute) => {
    const targetPath = nextRoute === "landing" ? "/" : `/${nextRoute}`;
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, "", targetPath);
    }
    runViewTransition(
      () => setRoute(nextRoute),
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

  if (route === "docs") {
    return (
      <Suspense fallback={<div className="min-h-screen bg-hm-canvas" />}>
        <DocsPage
          onOpenDashboard={() => navigate("app")}
          onNavigateLanding={() => navigate("landing")}
          onOpenLegal={(page) => navigate(page)}
          onOpenChangelog={() => navigate("changelog")}
        />
      </Suspense>
    );
  }

  if (route === "changelog") {
    return (
      <Suspense fallback={<div className="min-h-screen bg-hm-canvas" />}>
        <ChangelogPage
          onOpenDocs={() => navigate("docs")}
          onOpenDashboard={() => navigate("app")}
          onNavigateLanding={() => navigate("landing")}
        />
      </Suspense>
    );
  }

  if (route === "privacy" || route === "terms" || route === "security") {
    return (
      <Suspense fallback={<div className="min-h-screen bg-hm-canvas" />}>
        <LegalPage
          page={route}
          onSelectPage={(page) => navigate(page)}
          onOpenDocs={() => navigate("docs")}
          onOpenDashboard={() => navigate("app")}
          onNavigateLanding={() => navigate("landing")}
        />
      </Suspense>
    );
  }

  return (
    <LandingPage
      onOpenDashboard={() => navigate("app")}
      onOpenDocs={() => navigate("docs")}
      onOpenLegal={(page) => navigate(page)}
      onOpenChangelog={() => navigate("changelog")}
    />
  );
}
