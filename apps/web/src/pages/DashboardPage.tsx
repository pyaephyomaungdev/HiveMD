import {
  Activity,
  ArrowLeft,
  ArrowUpCircle,
  BookOpen,
  Check,
  Cpu,
  FolderGit2,
  Kanban,
  KeyRound,
  Menu,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Search,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { AgentsLogsView } from "@/components/dashboard/AgentsLogsView";
import { CompleteTaskDialog } from "@/components/dashboard/CompleteTaskDialog";
import { CreateTaskDialog } from "@/components/dashboard/CreateTaskDialog";
import { GraphView } from "@/components/dashboard/GraphView";
import { KanbanView } from "@/components/dashboard/KanbanView";
import { ModelsView } from "@/components/dashboard/ModelsView";
import { TaskDrawer } from "@/components/dashboard/TaskDrawer";
import { TeamTokensDialog } from "@/components/dashboard/TeamTokensDialog";
import { VaultView } from "@/components/dashboard/VaultView";
import { WorkspaceSignInDialog } from "@/components/dashboard/WorkspaceSignInDialog";
import { Badge } from "@/components/ui/badge";
import { BrandMark } from "@/components/ui/brand-mark";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import {
  DropdownSelect,
  type DropdownOption,
} from "@/components/ui/dropdown-menu";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { INSTALL_COMMAND, IS_DEMO_SITE } from "@/data/site";
import type { TaskItem } from "@/data/types";
import { useHivemark } from "@/data/use-hivemark";
import { runViewTransition } from "@/lib/view-transition";

type DashboardTab = "board" | "vault" | "graph" | "agents" | "models";

const TAB_LABELS: Record<DashboardTab, string> = {
  board: "Task Board",
  vault: "Markdown Vault",
  graph: "Wikilink Graph",
  agents: "Agents & Audit Logs",
  models: "Model Auto-Tiering",
};

export interface DashboardPageProps {
  onNavigateLanding: () => void;
  onOpenDocs?: () => void;
}

export function DashboardPage({
  onNavigateLanding,
  onOpenDocs,
}: DashboardPageProps) {
  const store = useHivemark();
  const [activeTab, setActiveTab] = useState<DashboardTab>("board");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem("hivemark.sidebarCollapsed") === "true";
    } catch {
      return false;
    }
  });
  const [search, setSearch] = useState("");
  const [clusterFilter, setClusterFilter] = useState("all");
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [selectedVaultPath, setSelectedVaultPath] = useState<string | null>(null);
  const [selectedGraphSlug, setSelectedGraphSlug] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [completeTarget, setCompleteTarget] = useState<TaskItem | null>(null);
  const [tokensOpen, setTokensOpen] = useState(false);
  const [updateState, setUpdateState] = useState<
    "idle" | "updating" | "restarting" | "copied" | "copy-error"
  >("idle");

  const resolveDashboardClaimModel = (task: TaskItem): string => {
    if (task.preferredModel?.trim()) return task.preferredModel.trim();
    const tierMatches = [...store.models]
      .filter((m) => m.tier === task.complexity)
      .sort((a, b) => a.inputPricePerM - b.inputPricePerM);
    return tierMatches[0]?.modelId ?? "google/gemini-2.5-flash";
  };

  const handleSelfUpdate = async () => {
    if (updateState === "updating" || updateState === "restarting") return;
    setUpdateState("updating");
    try {
      const res = await fetch("/api/system/update", {
        method: "POST",
        credentials: "same-origin",
      });
      if (res.ok) {
        const data = (await res.json()) as {
          updated?: boolean;
          restarting?: boolean;
        };
        if (data.restarting) {
          setUpdateState("restarting");
          const deadline = Date.now() + 15_000;
          const poll = async () => {
            while (Date.now() < deadline) {
              await new Promise((r) => window.setTimeout(r, 800));
              try {
                const h = await fetch("/api/health", {
                  credentials: "same-origin",
                });
                if (h.ok) {
                  window.location.reload();
                  return;
                }
              } catch {
                // Server is still restarting
              }
            }
            setUpdateState("idle");
          };
          void poll();
          return;
        }
        await store.refresh();
        setUpdateState("idle");
        return;
      }
    } catch {
      // Fall back to copying the CLI update command
    }

    const cmd =
      store.updateInfo?.updateCommand ?? "npm install -g hivemd@latest";
    try {
      await navigator.clipboard.writeText(cmd);
      setUpdateState("copied");
      window.setTimeout(() => setUpdateState("idle"), 2000);
    } catch {
      setUpdateState("copy-error");
    }
  };

  useEffect(() => {
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = "hidden";
    document.body.style.overflow = "hidden";
    return () => {
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
    };
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        "hivemark.sidebarCollapsed",
        String(sidebarCollapsed)
      );
    } catch {
      // Ignore storage errors in restricted environments
    }
  }, [sidebarCollapsed]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "\\") {
        e.preventDefault();
        setSidebarCollapsed((prev) => !prev);
      }
      if (mobileNavOpen && e.key === "Escape") {
        setMobileNavOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileNavOpen]);

  const clusters = useMemo(() => {
    const set = new Set<string>();
    for (const t of store.tasks) {
      if (t.clusterSlug) set.add(t.clusterSlug);
    }
    return ["all", ...Array.from(set).sort()];
  }, [store.tasks]);

  const clusterOptions = useMemo<DropdownOption[]>(
    () =>
      clusters.map((c) => ({
        value: c,
        label: c === "all" ? "All clusters" : `[[${c}]]`,
        mono: c !== "all",
      })),
    [clusters]
  );

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return store.tasks.filter((t) => {
      if (clusterFilter !== "all" && t.clusterSlug !== clusterFilter) {
        return false;
      }
      if (!q) return true;
      return (
        t.id.toLowerCase().includes(q) ||
        t.title.toLowerCase().includes(q) ||
        (t.assignee?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [clusterFilter, search, store.tasks]);

  const selectedTask = useMemo(
    () => store.tasks.find((t) => t.id === selectedTaskId) ?? null,
    [selectedTaskId, store.tasks]
  );

  const effectiveVaultPath = useMemo(() => {
    const realFiles = store.nodes.filter((n) => n.nodeType !== "phantom");
    if (
      selectedVaultPath &&
      realFiles.some((n) => n.relPath === selectedVaultPath)
    ) {
      return selectedVaultPath;
    }
    return (
      realFiles.find((n) => n.relPath === "knowledge/getting-started.md")
        ?.relPath ??
      realFiles.find((n) => n.nodeType === "knowledge")?.relPath ??
      realFiles.find((n) => n.nodeType === "cluster")?.relPath ??
      realFiles.find((n) => n.nodeType === "task")?.relPath ??
      realFiles[0]?.relPath ??
      null
    );
  }, [selectedVaultPath, store.nodes]);

  const effectiveGraphSlug = useMemo(() => {
    if (
      selectedGraphSlug &&
      store.nodes.some((n) => n.slug === selectedGraphSlug)
    ) {
      return selectedGraphSlug;
    }
    return (
      store.nodes.find((n) => n.nodeType !== "phantom")?.slug ??
      store.nodes[0]?.slug ??
      null
    );
  }, [selectedGraphSlug, store.nodes]);

  const isExampleDemo =
    !store.loading &&
    (store.mode === "demo" || IS_DEMO_SITE);

  const switchTab = (tab: DashboardTab) => {
    runViewTransition(() => {
      setActiveTab(tab);
      setMobileNavOpen(false);
    }, "dashboard-view-heading");
  };

  const handleNavigateToGraphNode = (slug: string) => {
    runViewTransition(() => {
      setSelectedGraphSlug(slug.toLowerCase());
      setActiveTab("graph");
    }, "dashboard-view-heading");
  };

  const handleOpenInVault = (relPathOrSlug: string) => {
    const clean = relPathOrSlug.toLowerCase();
    const matched = store.nodes.find(
      (n) =>
        (n.relPath.toLowerCase() === clean || n.slug === clean) &&
        n.nodeType !== "phantom"
    );
    const targetPath = matched?.relPath ?? relPathOrSlug;
    runViewTransition(() => {
      setSelectedVaultPath(targetPath);
      setActiveTab("vault");
    }, "dashboard-view-heading");
  };

  return (
    <div className="flex h-dvh w-screen overflow-hidden bg-hm-canvas text-hm-ink">
      {mobileNavOpen && (
        <div
          aria-hidden="true"
          onClick={() => setMobileNavOpen(false)}
          className="fixed inset-0 z-20 bg-hm-ink/25 lg:hidden"
        />
      )}

      {/* Left Sidebar (Independent Scroll & Collapsible) */}
      <aside
        aria-label="Workspace sidebar"
        className={`${mobileNavOpen ? "fixed inset-y-0 left-0 z-30 flex w-[232px]" : "hidden"
          } h-full shrink-0 flex-col overflow-hidden border-r border-hm-border bg-hm-subtle transition-[width] duration-150 lg:static lg:flex ${sidebarCollapsed ? "lg:w-[60px]" : "lg:w-[232px]"
          }`}
      >
        <div
          className={`flex h-14 shrink-0 items-center border-b border-hm-border ${sidebarCollapsed ? "justify-center px-2" : "justify-between px-4"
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
              onClick={() => setSidebarCollapsed(true)}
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
              {[
                { id: "board" as const, label: "Board", icon: Kanban },
                { id: "vault" as const, label: "Vault", icon: BookOpen },
                { id: "graph" as const, label: "Graph", icon: Network },
                { id: "agents" as const, label: "Agents & Logs", icon: Activity },
                { id: "models" as const, label: "Models", icon: Cpu },
              ].map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-label={item.label}
                    title={item.label}
                    onClick={() => switchTab(item.id)}
                    className={`flex w-full min-w-0 items-center rounded-[6px] text-[13px] font-medium transition-colors cursor-pointer ${sidebarCollapsed
                      ? "justify-center px-0 py-2"
                      : "gap-2.5 px-3 py-2"
                      } ${active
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
                  </button>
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
                        onClick={() => {
                          setClusterFilter(c);
                          if (activeTab !== "board") switchTab("board");
                        }}
                        className={`flex w-full min-w-0 items-center gap-2 rounded-[6px] px-3 py-1.5 text-[12px] transition-colors cursor-pointer ${active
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
          className={`shrink-0 border-t border-hm-border ${sidebarCollapsed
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
                className={`h-2.5 w-2.5 rounded-full ${store.mode === "live" ? "bg-hm-accent" : "bg-hm-border-strong"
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
                onClick={() => setTokensOpen(true)}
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
                  onClick={() => void handleSelfUpdate()}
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
                <p role="status" className="mt-1 text-[12px] text-hm-ink-muted">
                  Copy failed. Run <code className="break-all">{store.updateInfo?.updateCommand ?? "npm install -g hivemd@latest"}</code> in your terminal.
                </p>
              )}
              <div className="flex items-center justify-between gap-2">
                <Badge tone={store.mode === "live" ? "accent" : "neutral"} className="truncate">
                  {store.mode === "live" && !IS_DEMO_SITE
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
                  onClick={() => setTokensOpen(true)}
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

      {/* Right Content Panel (Independent Scroll) */}
      <div className="flex min-w-0 flex-1 h-full flex-col overflow-hidden">
        <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-hm-border bg-hm-surface px-3 py-2.5 sm:px-5 sm:py-3 lg:h-14">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              aria-label="Toggle navigation"
              onClick={() => setMobileNavOpen((o) => !o)}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] border border-hm-border lg:hidden cursor-pointer"
            >
              <Menu className="h-4 w-4" />
            </button>
            {sidebarCollapsed && (
              <button
                type="button"
                aria-label="Expand sidebar"
                title="Expand sidebar (⌘\)"
                onClick={() => setSidebarCollapsed(false)}
                className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-[6px] border border-hm-border text-hm-ink-muted hover:bg-hm-subtle hover:text-hm-ink lg:inline-flex cursor-pointer"
              >
                <PanelLeftOpen className="h-4 w-4" />
              </button>
            )}
            <h1
              id="dashboard-view-heading"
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
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Filter tasks..."
                    aria-label="Filter tasks"
                    className="h-9 w-full rounded-[6px] sm:h-8 sm:w-44 border border-hm-border bg-hm-canvas pl-8 pr-2.5 text-[13px] text-hm-ink"
                  />
                </div>
                <DropdownSelect
                  value={clusterFilter}
                  onChange={setClusterFilter}
                  options={clusterOptions}
                  ariaLabel="Filter by cluster"
                  className="min-w-0 flex-1 sm:w-44 sm:flex-none"
                />
              </>
            )}
            <Button
              variant="primary"
              size="sm"
              className={activeTab === "board" ? "shrink-0" : "ml-auto"}
              onClick={() => setCreateOpen(true)}
            >
              <Plus className="h-3.5 w-3.5" />
              New Task
            </Button>
          </div>
        </header>

        {isExampleDemo && (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-hm-amber-border bg-hm-amber-tint px-3 py-1.5 text-[12px] text-hm-amber-ink sm:px-5">
            <span>
              <strong>Demo workspace.</strong>{" "}
              Install locally with <code className="break-words font-mono text-hm-ink">{INSTALL_COMMAND}</code>.
            </span>
            <CopyButton text={INSTALL_COMMAND} label="Copy" className="text-hm-amber-ink" />
          </div>
        )}

        <main className="flex min-h-0 flex-1 overflow-hidden">
          {activeTab === "board" && (
            <>
              <ScrollArea
                type="auto"
                orientation="both"
                className="h-full min-w-0 flex-1"
                viewportClassName="p-3 sm:p-5 [&>div]:!block lg:[&>div]:!h-full"
              >
                <KanbanView
                  tasks={filteredTasks}
                  selectedTaskId={selectedTaskId}
                  onSelectTask={(t) => setSelectedTaskId(t.id)}
                  onClaimTask={async (task) => {
                    await store.claimTask(
                      "dashboard",
                      resolveDashboardClaimModel(task),
                      task.id
                    );
                    setSelectedTaskId(task.id);
                  }}
                  onOpenComplete={(task) => setCompleteTarget(task)}
                  onReleaseLock={store.releaseLock}
                  onNavigateToGraphNode={handleNavigateToGraphNode}
                  onEditInVault={handleOpenInVault}
                />
              </ScrollArea>
              {selectedTask && (
                <div className="fixed inset-y-0 right-0 z-20 w-full max-w-[480px] border-l border-hm-border bg-hm-surface shadow-[-12px_0_30px_-16px_rgba(23,22,20,0.18)] lg:static lg:z-auto lg:w-[460px] xl:w-[480px] lg:shrink-0 lg:shadow-none h-full overflow-hidden">
                  <TaskDrawer
                    key={selectedTask.id}
                    task={selectedTask}
                    fetchTaskDetails={store.fetchTaskDetails}
                    fetchTaskGitDiff={store.fetchTaskGitDiff}
                    onClose={() => setSelectedTaskId(null)}
                    onClaim={async (task) => {
                      await store.claimTask(
                        "dashboard",
                        resolveDashboardClaimModel(task),
                        task.id
                      );
                      setSelectedTaskId(task.id);
                    }}
                    onHandoff={store.handoffTask}
                    onOpenComplete={(task) => setCompleteTarget(task)}
                    onReleaseLock={store.releaseLock}
                    onDeleteTask={store.deleteTask}
                    onNavigateToGraphNode={handleNavigateToGraphNode}
                    onEditInVault={handleOpenInVault}
                  />
                </div>
              )}
            </>
          )}

          {activeTab === "vault" && (
            <div className="min-w-0 flex-1 h-full overflow-hidden">
              <VaultView
                tree={store.vaultTree}
                nodes={store.nodes}
                edges={store.edges}
                selectedPath={effectiveVaultPath}
                onSelectPath={(p) => setSelectedVaultPath(p || null)}
                readVaultFile={store.readVaultFile}
                saveVaultFile={store.saveVaultFile}
                createVaultFile={store.createVaultFile}
                deleteVaultFile={store.deleteVaultFile}
                createVaultFolder={store.createVaultFolder}
                searchVaultContent={store.searchVaultContent}
                renameVaultFile={store.renameVaultFile}
                uploadVaultAsset={store.uploadVaultAsset}
                onOpenInGraph={handleNavigateToGraphNode}
                onOpenTaskOnBoard={(taskId) => {
                  setSelectedTaskId(taskId);
                  switchTab("board");
                }}
              />
            </div>
          )}

          {activeTab === "graph" && (
            <div className="min-w-0 flex-1 h-full overflow-hidden p-5">
              <GraphView
                nodes={store.nodes}
                edges={store.edges}
                tasks={store.tasks}
                selectedSlug={effectiveGraphSlug}
                onSelectSlug={setSelectedGraphSlug}
                fetchNodeMarkdown={store.fetchNodeMarkdown}
                onEditInVault={handleOpenInVault}
              />
            </div>
          )}

          {activeTab === "agents" && (
            <div className="min-w-0 flex-1 h-full overflow-hidden p-5">
              <AgentsLogsView
                tasks={store.tasks}
                logs={store.logs}
                onReleaseLock={store.releaseLock}
              />
            </div>
          )}

          {activeTab === "models" && (
            <div className="min-w-0 flex-1 h-full overflow-hidden p-5">
              <ModelsView
                models={store.models}
                onSyncModels={store.syncModels}
              />
            </div>
          )}
        </main>
      </div>

      <CreateTaskDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreate={async (payload) => {
          const created = await store.createTask(payload);
          setSelectedTaskId(created.id);
        }}
      />

      <CompleteTaskDialog
        task={completeTarget}
        onClose={() => setCompleteTarget(null)}
        onComplete={async (taskId, payload) => {
          await store.completeTask(taskId, payload);
        }}
      />

      <WorkspaceSignInDialog
        open={store.authRequired}
        dialect={store.health?.dialect ?? "d1"}
        authMode={store.health?.authMode ?? "token"}
        onSignIn={store.signInWithToken}
        onContinueDemo={store.enterDemoMode}
      />

      <TeamTokensDialog
        open={tokensOpen}
        onClose={() => setTokensOpen(false)}
        mode={store.mode}
        dialect={store.health?.dialect ?? "sqlite"}
        authSession={store.authSession}
        onListTokens={store.listWorkspaceTokens}
        onCreateToken={store.createWorkspaceToken}
        onRevokeToken={store.revokeWorkspaceToken}
        onSignOut={store.signOut}
      />
    </div>
  );
}
