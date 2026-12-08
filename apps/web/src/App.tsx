import { useEffect, useState } from "react";
import { runViewTransition } from "@/lib/view-transition";
import { DashboardPage } from "@/pages/DashboardPage";
import { DocsPage } from "@/pages/DocsPage";
import { LandingPage } from "@/pages/LandingPage";
import { LegalPage, type LegalPageKind } from "@/pages/LegalPage";

type AppRoute = "landing" | "app" | "docs" | LegalPageKind;

function getRouteFromLocation(): AppRoute {
  const path = window.location.pathname;
  if (path.startsWith("/app")) return "app";
  if (path.startsWith("/docs")) return "docs";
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
      <DashboardPage
        onNavigateLanding={() => navigate("landing")}
        onOpenDocs={() => navigate("docs")}
      />
    );
  }

  if (route === "docs") {
    return (
      <DocsPage
        onOpenDashboard={() => navigate("app")}
        onNavigateLanding={() => navigate("landing")}
        onOpenLegal={(page) => navigate(page)}
      />
    );
  }

  if (route === "privacy" || route === "terms" || route === "security") {
    return (
      <LegalPage
        page={route}
        onSelectPage={(page) => navigate(page)}
        onOpenDocs={() => navigate("docs")}
        onOpenDashboard={() => navigate("app")}
        onNavigateLanding={() => navigate("landing")}
      />
    );
  }

  return (
    <LandingPage
      onOpenDashboard={() => navigate("app")}
      onOpenDocs={() => navigate("docs")}
      onOpenLegal={(page) => navigate(page)}
    />
  );
}
