import { Menu, PanelLeftOpen, Plus, Search } from "lucide-react";
import { useState } from "react";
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
}: DashboardHeaderProps) {
  return (
    <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-hm-border bg-hm-surface px-5 py-3">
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

      <div className="flex flex-wrap items-center gap-2.5">
        {activeTab === "board" && (
          <>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-hm-ink-muted" />
              <input
                type="search"
                value={search}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Filter tasks..."
                aria-label="Filter tasks"
                className="h-8 w-44 rounded-[6px] border border-hm-border bg-hm-canvas pl-8 pr-2.5 text-[12.5px] text-hm-ink"
              />
            </div>
            <DropdownSelect
              value={clusterFilter}
              onChange={onClusterFilterChange}
              options={clusterOptions}
              ariaLabel="Filter by cluster"
              className="w-44"
            />
          </>
        )}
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
  const [demoCliCopied, setDemoCliCopied] = useState(false);
  return (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-hm-amber-border bg-hm-amber-tint px-5 py-2 text-[12px] text-hm-amber-ink">
      <span>
        <strong>Example Demo:</strong> In-browser preview only. Run{" "}
        <code className="rounded bg-hm-surface/70 px-1.5 py-0.5 font-mono text-[11.5px] text-hm-ink">
          npx -y hivemd@latest init
        </code>{" "}
        in your project terminal to launch your real local vault.
      </span>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard
            ?.writeText("npx -y hivemd@latest init")
            .catch(() => undefined);
          setDemoCliCopied(true);
          window.setTimeout(() => setDemoCliCopied(false), 1800);
        }}
        className="inline-flex shrink-0 items-center gap-1 rounded-[5px] border border-hm-amber-border bg-hm-surface px-2 py-0.5 text-[11px] font-medium text-hm-ink hover:bg-hm-subtle cursor-pointer"
      >
        {demoCliCopied ? "Copied CLI" : "Copy CLI"}
      </button>
    </div>
  );
}
