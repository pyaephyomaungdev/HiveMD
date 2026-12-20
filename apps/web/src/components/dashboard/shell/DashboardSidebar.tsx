import {
  ArrowLeft,
  ArrowUpCircle,
  Check,
  FolderGit2,
  KeyRound,
  PanelLeftClose,
  RefreshCw,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { BrandMark } from "@/components/ui/brand-mark";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { dashboardPath, isDashboardNavigation } from "@/lib/dashboard-route";
import type { HivemarkStore } from "@/data/use-hivemark";
import { DASHBOARD_NAV_ITEMS, type DashboardTab } from "./dashboard-tabs";
import type { SelfUpdateState } from "./useSelfUpdate";

type SidebarStore = Pick<
  HivemarkStore,
  "mode" | "health" | "loading" | "updateInfo" | "refresh"
>;

export interface DashboardSidebarProps {
  store: SidebarStore;
  mobileNavOpen: boolean;
  collapsed: boolean;
  onCollapse: () => void;
  activeTab: DashboardTab;
  onSwitchTab: (tab: DashboardTab) => void;
  clusters: string[];
  clusterFilter: string;
  onSelectCluster: (cluster: string) => void;
  updateState: SelfUpdateState;
  onSelfUpdate: () => void;
  onOpenTokens: () => void;
  onNavigateLanding: () => void;
  onOpenDocs?: () => void;
}

/** Workspace sidebar: brand, view navigation, cluster filter and footer. */
export function DashboardSidebar({
  store,
  mobileNavOpen,
  collapsed: sidebarCollapsed,
  onCollapse,
  activeTab,
  onSwitchTab,
  clusters,
  clusterFilter,
  onSelectCluster,
  updateState,
  onSelfUpdate,
  onOpenTokens,
  onNavigateLanding,
  onOpenDocs,
}: DashboardSidebarProps) {
  return (
    <aside
      aria-label="Workspace sidebar"
      className={`${
        mobileNavOpen ? "fixed inset-y-0 left-0 z-30 flex w-[232px]" : "hidden"
      } h-full shrink-0 flex-col overflow-hidden border-r border-hm-border bg-hm-subtle transition-[width] duration-150 lg:static lg:flex ${
        sidebarCollapsed ? "lg:w-[60px]" : "lg:w-[232px]"
      }`}
    >
      <div
        className={`flex h-14 shrink-0 items-center border-b border-hm-border ${
          sidebarCollapsed ? "justify-center px-2" : "justify-between px-4"
        }`}
      >
        <button
          type="button"
          onClick={onNavigateLanding}
          title="HiveMD Overview"
          aria-label="HiveMD Overview"
          className="flex min-w-0 items-center gap-2.5 text-[15px] font-semibold text-hm-ink cursor-pointer"
        >
          <BrandMark className="h-5 w-5 shrink-0" />
          {!sidebarCollapsed && <span className="truncate">HiveMD</span>}
        </button>
        {!sidebarCollapsed && (
          <button
            type="button"
            onClick={onCollapse}
            aria-label="Collapse sidebar"
            title="Collapse sidebar (⌘\)"
            className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-hm-ink-muted hover:bg-hm-surface hover:text-hm-ink lg:inline-flex cursor-pointer"
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>
        )}
      </div>

      <ScrollArea
        className="flex-1 min-h-0"
        viewportClassName={sidebarCollapsed ? "p-2" : "p-3"}
      >
        <div className="space-y-5">
          <nav className="space-y-1" aria-label="Dashboard sections">
            {DASHBOARD_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <a
                  key={item.id}
                  href={dashboardPath({ tab: item.id })}
                  aria-current={active ? "page" : undefined}
                  aria-label={item.label}
                  title={item.label}
                  onClick={(event) => {
                    if (!isDashboardNavigation(event)) return;
                    event.preventDefault();
                    onSwitchTab(item.id);
                  }}
                  className={`flex w-full min-w-0 items-center rounded-[6px] text-[13px] font-medium transition-colors cursor-pointer ${
                    sidebarCollapsed
                      ? "justify-center px-0 py-2"
                      : "gap-2.5 px-3 py-2"
                  } ${
                    active
                      ? "bg-hm-surface text-hm-ink border border-hm-border"
                      : "text-hm-ink-muted hover:bg-hm-surface/60 hover:text-hm-ink border border-transparent"
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 ${active ? "text-hm-accent" : "text-hm-ink-muted"}`}
                  />
                  {!sidebarCollapsed && (
                    <span className="truncate">{item.label}</span>
                  )}
                </a>
              );
            })}
          </nav>

          {/* Sidebar Clusters Quick-Filter */}
          {!sidebarCollapsed && clusters.length > 1 && (
            <div className="border-t border-hm-border pt-4">
              <div className="px-3 pb-1.5 text-[11px] font-medium text-hm-ink-muted">
                Clusters
              </div>
              <div className="space-y-0.5">
                {clusters.map((c) => {
                  const active = clusterFilter === c;
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() => onSelectCluster(c)}
                      className={`flex w-full min-w-0 items-center gap-2 rounded-[6px] px-3 py-1.5 text-[12px] transition-colors cursor-pointer ${
                        active
                          ? "bg-hm-cobalt-tint text-hm-cobalt-ink font-medium"
                          : "text-hm-ink-muted hover:bg-hm-surface/60 hover:text-hm-ink"
                      }`}
                    >
                      <FolderGit2 className="h-3.5 w-3.5 shrink-0" />
                      <span
                        className={`truncate ${c !== "all" ? "font-mono text-[12px]" : ""}`}
                        title={c === "all" ? "All clusters" : `[[${c}]]`}
                      >
                        {c === "all" ? "All clusters" : `[[${c}]]`}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </ScrollArea>

      <div
        className={`shrink-0 border-t border-hm-border ${
          sidebarCollapsed
            ? "flex flex-col items-center gap-2 p-2"
            : "p-3 space-y-2.5"
        }`}
      >
        {sidebarCollapsed ? (
          <>
            <span
              title={
                store.mode === "live"
                  ? `Live · ${store.health?.dialect ?? "sqlite"}`
                  : "Preview Vault"
              }
              className={`h-2.5 w-2.5 rounded-full ${
                store.mode === "live" ? "bg-hm-accent" : "bg-hm-border-strong"
              }`}
            />
            <button
              type="button"
              onClick={() => void store.refresh()}
              aria-label="Refresh workspace state"
              title="Refresh workspace state"
              className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-hm-ink-muted hover:bg-hm-surface hover:text-hm-ink cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onOpenTokens}
              aria-label="MCP & Team Keys"
              title="MCP & Team Keys"
              className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-hm-ink-muted hover:bg-hm-surface hover:text-hm-ink cursor-pointer"
            >
              <KeyRound className="h-3.5 w-3.5" />
            </button>
            <ThemeToggle className="h-7 w-7 border-transparent bg-transparent" />
            <button
              type="button"
              onClick={onNavigateLanding}
              aria-label="Back to Overview"
              title="Back to Overview"
              className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-hm-ink-muted hover:bg-hm-surface hover:text-hm-ink cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
            </button>
          </>
        ) : (
          <>
            {store.updateInfo?.updateAvailable && store.updateInfo.latestVersion && (
              <button
                type="button"
                disabled={updateState === "updating" || updateState === "restarting"}
                onClick={onSelfUpdate}
                title={`Click to update to v${store.updateInfo.latestVersion} (${store.updateInfo.updateCommand})`}
                className="flex w-full items-center justify-between gap-2 rounded-[6px] border border-hm-accent/30 bg-hm-accent/10 px-2.5 py-1.5 text-[12px] font-medium text-hm-accent hover:bg-hm-accent/15 disabled:opacity-70 cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5 truncate">
                  {updateState === "copied" ? (
                    <Check className="h-3.5 w-3.5 shrink-0" />
                  ) : updateState === "updating" || updateState === "restarting" ? (
                    <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin" />
                  ) : (
                    <ArrowUpCircle className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span className="truncate">
                    {updateState === "copied"
                      ? "Copied update cmd"
                      : updateState === "updating"
                        ? "Updating..."
                        : updateState === "restarting"
                          ? "Restarting..."
                          : updateState === "copy-error"
                            ? "Retry update"
                            : `Update v${store.updateInfo.latestVersion}`}
                  </span>
                </span>
              </button>
            )}
            {updateState === "copy-error" && (
              <p role="status" className="text-[12px] text-hm-ink-muted">
                Copy failed. Run <code className="break-all">{store.updateInfo?.updateCommand ?? "npm install -g hivemd@latest"}</code> in your terminal.
              </p>
            )}
            <div className="flex items-center justify-between gap-2">
              <Badge tone={store.mode === "live" ? "accent" : "neutral"} className="truncate">
                {store.mode === "live" && import.meta.env.VITE_DEMO_SITE !== "true"
                  ? `Live · ${store.health?.dialect ?? "sqlite"}`
                  : store.loading
                    ? "Connecting..."
                    : "Demo workspace"}
              </Badge>
              <div className="flex items-center gap-1">
                <ThemeToggle className="h-7 w-7 border-transparent bg-transparent" />
                <button
                  type="button"
                  onClick={() => void store.refresh()}
                  aria-label="Refresh workspace state"
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-hm-ink-muted hover:bg-hm-surface hover:text-hm-ink cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={onOpenTokens}
                className="inline-flex items-center gap-1.5 text-[12px] text-hm-ink-muted hover:text-hm-ink cursor-pointer"
              >
                <KeyRound className="h-3.5 w-3.5" />
                MCP & Keys
              </button>
              <div className="flex items-center gap-2.5">
                {onOpenDocs && (
                  <button
                    type="button"
                    onClick={onOpenDocs}
                    className="text-[12px] text-hm-ink-muted hover:text-hm-ink cursor-pointer"
                  >
                    Docs
                  </button>
                )}
                <button
                  type="button"
                  onClick={onNavigateLanding}
                  className="text-[12px] text-hm-ink-muted hover:text-hm-ink cursor-pointer"
                >
                  ← Overview
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
