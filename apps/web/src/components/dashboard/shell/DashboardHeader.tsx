import type { ReactNode } from "react";
import { Menu, PanelLeftOpen, Plus, Search } from "lucide-react";
import { CopyButton } from "@/components/ui/copy-button";
import { INSTALL_COMMAND } from "@/data/site";
import { Button } from "@/components/ui/button";
import {
  DropdownSelect,
  type DropdownOption,
} from "@/components/ui/dropdown-menu";
import {
  DASHBOARD_HEADING_ID,
  TAB_LABELS,
  type DashboardTab,
} from "./dashboard-tabs";

export interface DashboardHeaderProps {
  activeTab: DashboardTab;
  sidebarCollapsed: boolean;
  onExpandSidebar: () => void;
  onToggleMobileNav: () => void;
  search: string;
  onSearchChange: (value: string) => void;
  clusterFilter: string;
  onClusterFilterChange: (value: string) => void;
  clusterOptions: DropdownOption[];
  onCreateTask: () => void;
  notifications?: ReactNode;
}

/** View title, board filters and the New Task action. */
export function DashboardHeader({
  activeTab,
  sidebarCollapsed,
  onExpandSidebar,
  onToggleMobileNav,
  search,
  onSearchChange,
  clusterFilter,
  onClusterFilterChange,
  clusterOptions,
  onCreateTask,
  notifications,
}: DashboardHeaderProps) {
  return (
    <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-hm-border bg-hm-surface px-3 py-2.5 sm:px-5 sm:py-3 lg:h-14 lg:py-0">
      <div className="flex min-w-0 items-center gap-2.5">
        <button
          type="button"
          aria-label="Toggle navigation"
          onClick={onToggleMobileNav}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] border border-hm-border lg:hidden cursor-pointer"
        >
          <Menu className="h-4 w-4" />
        </button>
        {sidebarCollapsed && (
          <button
            type="button"
            aria-label="Expand sidebar"
            title="Expand sidebar (⌘\)"
            onClick={onExpandSidebar}
            className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-[6px] border border-hm-border text-hm-ink-muted hover:bg-hm-subtle hover:text-hm-ink lg:inline-flex cursor-pointer"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>
        )}
        <h1
          id={DASHBOARD_HEADING_ID}
          tabIndex={-1}
          className="truncate text-[18px] font-semibold text-hm-ink outline-none"
        >
          {TAB_LABELS[activeTab]}
        </h1>
      </div>

      <div className={`flex flex-wrap items-center gap-2 sm:w-auto sm:gap-2.5 ${activeTab === "board" ? "w-full" : ""}`}>
        {activeTab === "board" && (
          <>
            <div className="relative min-w-0 flex-[1_0_100%] sm:flex-none">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-hm-ink-muted" />
              <input
                type="search"
                value={search}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Filter tasks..."
                aria-label="Filter tasks"
                className="h-9 w-full rounded-[6px] sm:h-8 sm:w-44 border border-hm-border bg-hm-canvas pl-8 pr-2.5 text-[13px] text-hm-ink"
              />
            </div>
            <DropdownSelect
              value={clusterFilter}
              onChange={onClusterFilterChange}
              options={clusterOptions}
              ariaLabel="Filter by cluster"
              className="min-w-0 flex-1 sm:w-44 sm:flex-none"
            />
          </>
        )}
        {notifications}
        <Button variant="primary" size="sm" onClick={onCreateTask}>
          <Plus className="h-3.5 w-3.5" />
          New Task
        </Button>
      </div>
    </header>
  );
}

/** Amber banner shown on the hosted example demo, with a copy-CLI button. */
export function DemoBanner() {
  return (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-hm-amber-border bg-hm-amber-tint px-3 py-1.5 text-[12px] text-hm-amber-ink sm:px-5">
      <span>
        <strong>Demo workspace.</strong>{" "}
        Install locally with <code className="break-words font-mono text-hm-ink">{INSTALL_COMMAND}</code>.
      </span>
      <CopyButton text={INSTALL_COMMAND} label="Copy" className="text-hm-amber-ink" />
    </div>
  );
}
