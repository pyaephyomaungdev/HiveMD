import type { DashboardTab } from "@/components/dashboard/shell/dashboard-tabs";

export interface DashboardRoute {
  tab: DashboardTab;
  taskId?: string;
  resume?: boolean;
  note?: string;
  heading?: string;
}

const tabs = new Set<string>(["board", "vault", "graph", "agents", "models"]);

export function parseDashboardRoute(path: string): DashboardRoute {
  const [pathname, search] = path.split("?", 2);
  const task = /^\/app\/tasks\/([a-z0-9][a-z0-9._-]{0,63})\/?$/i.exec(pathname ?? "");
  if (task?.[1]) {
    return { tab: "board", taskId: task[1].toUpperCase(), resume: new URLSearchParams(search).get("resume") === "1" };
  }
  const tab = /^\/app\/([a-z]+)\/?$/.exec(pathname ?? "")?.[1];
  if (tab === "vault") {
    const params = new URLSearchParams(search);
    return { tab: "vault", note: params.get("note") || undefined, heading: params.get("heading") || undefined };
  }
  return { tab: tab && tabs.has(tab) ? tab as DashboardTab : "board" };
}

export function dashboardPath(route: DashboardRoute): string {
  if (route.tab === "board") {
    if (route.taskId) return `/app/tasks/${encodeURIComponent(route.taskId)}${route.resume ? "?resume=1" : ""}`;
    return "/app";
  }
  if (route.tab === "vault" && route.note) {
    const params = new URLSearchParams({ note: route.note });
    if (route.heading) params.set("heading", route.heading);
    return `/app/vault?${params}`;
  }
  return `/app/${route.tab}`;
}


export function isDashboardNavigation(event: Pick<MouseEvent, "button" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey">) {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}
