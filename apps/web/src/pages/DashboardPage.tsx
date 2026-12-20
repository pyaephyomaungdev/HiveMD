import { AttentionNotifications } from "@/components/dashboard/AttentionNotifications";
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
import {
  DashboardHeader,
  DemoBanner,
} from "@/components/dashboard/shell/DashboardHeader";
import { DashboardSidebar } from "@/components/dashboard/shell/DashboardSidebar";
import type { DashboardTab } from "@/components/dashboard/shell/dashboard-tabs";
import { useSelfUpdate } from "@/components/dashboard/shell/useSelfUpdate";
import { Button } from "@/components/ui/button";
import type { DropdownOption } from "@/components/ui/dropdown-menu";
import { ScrollArea } from "@/components/ui/scroll-area";
import { IS_DEMO_SITE } from "@/data/site";
import type { TaskItem } from "@/data/types";
import { useHivemark } from "@/data/use-hivemark";
import type { DashboardRoute } from "@/lib/dashboard-route";

export interface DashboardPageProps {
  route: DashboardRoute;
  onNavigateDashboard: (route: DashboardRoute) => void;
  onNavigateLanding: () => void;
  onOpenDocs?: () => void;
}

export function DashboardPage({
  route,
  onNavigateDashboard,
  onNavigateLanding,
  onOpenDocs,
}: DashboardPageProps) {
  const store = useHivemark();
  const { tab: activeTab, taskId: selectedTaskId } = route;
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem("hivemark.sidebarCollapsed") === "true";
    } catch {
      return false;
    }
  });
  const [resumeRequests, setResumeRequests] = useState(0);
  const [search, setSearch] = useState("");
  const [clusterFilter, setClusterFilter] = useState("all");
  const [selectedVaultPath, setSelectedVaultPath] = useState<string | null>(null);
  const [selectedGraphSlug, setSelectedGraphSlug] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [completeTarget, setCompleteTarget] = useState<TaskItem | null>(null);
  const [tokensOpen, setTokensOpen] = useState(false);
  const { updateState, handleSelfUpdate } = useSelfUpdate(store);

  const selectTask = (taskId: string | null) => {
    onNavigateDashboard({ tab: "board", taskId: taskId ?? undefined });
  };

  const resolveDashboardClaimModel = (task: TaskItem): string => {
    if (task.preferredModel?.trim()) return task.preferredModel.trim();
    const tierMatches = [...store.models]
      .filter((m) => m.tier === task.complexity)
      .sort((a, b) => a.inputPricePerM - b.inputPricePerM);
    return tierMatches[0]?.modelId ?? "google/gemini-2.5-flash";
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
    setMobileNavOpen(false);
    onNavigateDashboard({ tab });
  };

  const handleNavigateToGraphNode = (slug: string) => {
    setSelectedGraphSlug(slug.toLowerCase());
    switchTab("graph");
  };

  const handleOpenInVault = (relPathOrSlug: string) => {
    const clean = relPathOrSlug.toLowerCase();
    const matched = store.nodes.find(
      (n) =>
        (n.relPath.toLowerCase() === clean || n.slug === clean) &&
        n.nodeType !== "phantom"
    );
    const targetPath = matched?.relPath ?? relPathOrSlug;
    setSelectedVaultPath(targetPath);
    switchTab("vault");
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
      <DashboardSidebar
        store={store}
        mobileNavOpen={mobileNavOpen}
        collapsed={sidebarCollapsed}
        onCollapse={() => setSidebarCollapsed(true)}
        activeTab={activeTab}
        onSwitchTab={switchTab}
        clusters={clusters}
        clusterFilter={clusterFilter}
        onSelectCluster={(c) => {
          setClusterFilter(c);
          if (activeTab !== "board") switchTab("board");
        }}
        updateState={updateState}
        onSelfUpdate={() => void handleSelfUpdate()}
        onOpenTokens={() => setTokensOpen(true)}
        onNavigateLanding={onNavigateLanding}
        onOpenDocs={onOpenDocs}
      />

      {/* Right Content Panel (Independent Scroll) */}
      <div className="flex min-w-0 flex-1 h-full flex-col overflow-hidden">
        <DashboardHeader
          activeTab={activeTab}
          sidebarCollapsed={sidebarCollapsed}
          onExpandSidebar={() => setSidebarCollapsed(false)}
          onToggleMobileNav={() => setMobileNavOpen((o) => !o)}
          search={search}
          onSearchChange={setSearch}
          clusterFilter={clusterFilter}
          onClusterFilterChange={setClusterFilter}
          clusterOptions={clusterOptions}
          notifications={<AttentionNotifications live={store.mode === "live" && !store.loading} />}
          onCreateTask={() => setCreateOpen(true)}
        />

        {isExampleDemo && <DemoBanner />}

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
                  live={store.mode === "live"}
                  selectedTaskId={selectedTaskId ?? null}
                  onSelectTask={(task) => selectTask(task.id)}
                  onOpenResume={(task) => {
                    setResumeRequests((count) => count + 1);
                    onNavigateDashboard({ tab: "board", taskId: task.id, resume: true });
                  }}
                  onClaimTask={async (task) => {
                    await store.claimTask(
                      "dashboard",
                      resolveDashboardClaimModel(task),
                      task.id
                    );
                    selectTask(task.id);
                  }}
                  onOpenComplete={(task) => setCompleteTarget(task)}
                  onReleaseLock={store.releaseLock}
                  onNavigateToGraphNode={handleNavigateToGraphNode}
                  onEditInVault={handleOpenInVault}
                />
              </ScrollArea>
              {selectedTaskId && !selectedTask && !store.loading && (
                <div role="status" className="fixed inset-x-3 bottom-3 z-20 flex items-center justify-between gap-2 rounded-md border border-hm-border bg-hm-surface p-3 text-sm lg:left-auto">
                  <span>Task {selectedTaskId} was not found in this workspace.</span>
                  <Button size="sm" onClick={() => selectTask(null)}>Back to Board</Button>
                </div>
              )}
              {selectedTask && (
                <div className="fixed inset-y-0 right-0 z-20 w-full max-w-[480px] border-l border-hm-border bg-hm-surface shadow-[-12px_0_30px_-16px_rgba(23,22,20,0.18)] lg:static lg:z-auto lg:w-[460px] xl:w-[480px] lg:shrink-0 lg:shadow-none h-full overflow-hidden">
                  <TaskDrawer
                    key={selectedTask.id}
                    task={selectedTask}
                    resumeRequest={route.resume ? resumeRequests : undefined}
                    fetchTaskDetails={store.fetchTaskDetails}
                    fetchTaskGitDiff={store.fetchTaskGitDiff}
                    fetchTaskPullRequest={store.fetchTaskPullRequest}
                    onClose={() => selectTask(null)}
                    onClaim={async (task) => {
                      await store.claimTask(
                        "dashboard",
                        resolveDashboardClaimModel(task),
                        task.id
                      );
                      selectTask(task.id);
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
                routeNote={route.note}
                routeHeading={route.heading}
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
                  selectTask(taskId);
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
          selectTask(created.id);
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
