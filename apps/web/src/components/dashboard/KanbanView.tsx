import {
  Bell,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  FilePenLine,
  Lock,
  MoreHorizontal,
  Network,
  Play,
  Unlock,
} from "lucide-react";
import { useEffect, useState } from "react";
import { TaskReviewBadges, useTaskReviews } from "./TaskReviewBadges";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ContextMenuSurface,
  useContextMenu,
  type ContextMenuEntry,
} from "@/components/ui/context-menu";
import { ScrollArea } from "@/components/ui/scroll-area";
import { dashboardPath, isDashboardNavigation } from "@/lib/dashboard-route";
import { getTaskRecoveryState } from "@/data/task-recovery";
import type { TaskComplexity, TaskItem, TaskStatus } from "@/data/types";

const COLUMNS: Array<{ status: TaskStatus; label: string }> = [
  { status: "backlog", label: "Backlog" },
  { status: "ready", label: "Ready" },
  { status: "claimed", label: "Claimed" },
  { status: "in_progress", label: "In Progress" },
  { status: "review", label: "Review" },
  { status: "done", label: "Done" },
];

const TIER_LABEL: Record<
  TaskComplexity,
  { text: string; tone: "accent" | "amber" | "crimson" }
> = {
  low: { text: "T1 Low", tone: "accent" },
  medium: { text: "T2 Med", tone: "amber" },
  high: { text: "T3 High", tone: "crimson" },
};

function formatLeaseRemaining(
  leaseExpiresAt: string | null,
  nowMs: number
): string | null {
  if (!leaseExpiresAt) return null;
  const diffMs = Date.parse(leaseExpiresAt) - nowMs;
  if (!Number.isFinite(diffMs)) return null;
  if (diffMs <= 0) return "Expired";
  const mins = Math.floor(diffMs / 60_000);
  const secs = Math.floor((diffMs % 60_000) / 1000);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export interface KanbanViewProps {
  tasks: TaskItem[];
  live: boolean;
  selectedTaskId: string | null;
  onSelectTask: (task: TaskItem) => void;
  onOpenResume?: (task: TaskItem) => void;
  onClaimTask: (task: TaskItem) => Promise<void>;
  onOpenComplete: (task: TaskItem) => void;
  onReleaseLock: (taskId: string) => Promise<void>;
  onNavigateToGraphNode: (slug: string) => void;
  onEditInVault?: (slug: string) => void;
}

export function KanbanView({
  tasks,
  live,
  selectedTaskId,
  onSelectTask,
  onOpenResume,
  onClaimTask,
  onOpenComplete,
  onReleaseLock,
  onNavigateToGraphNode,
  onEditInVault,
}: KanbanViewProps) {
  const [attentionOnly, setAttentionOnly] = useState(false);
  const [mobileStatus, setMobileStatus] = useState("all");
  const [hoveredCluster, setHoveredCluster] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const contextMenu = useContextMenu<TaskItem>();
  const { reviews, checked, checking } = useTaskReviews(tasks, live);
  const attentionByTask = new Map(tasks.map((task) => {
    const { leaseExpired, claimable } = getTaskRecoveryState(task, nowMs);
    const resume = claimable && Boolean(task.recovery?.checkpointId);
    const review = checked[task.id] === task.version ? reviews[task.id] : undefined;
    const manualReview = task.status === "review" && (!live || checked[task.id] === task.version) && !review;
    const reviewNeeded = task.status === "review" && (
      manualReview || review?.review === "needed" || review?.review === "changes_requested"
    );
    const ciFailed = task.status === "review" && review?.ci === "failed";
    return [task.id, { leaseExpired, resume, review, manualReview, needsAttention: leaseExpired || resume || reviewNeeded || ciFailed }];
  }));
  const attentionTasks = tasks.filter((task) => attentionByTask.get(task.id)?.needsAttention);
  const visibleTasks = attentionOnly ? attentionTasks : tasks;
  const missingReview = live && tasks.some((task) => task.status === "review" && checked[task.id] !== task.version);

  useEffect(() => {
    const hasLeases = tasks.some((t) => Boolean(t.leaseExpiresAt));
    if (!hasLeases) return;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [tasks]);

  const buildMenuItems = (task: TaskItem): ContextMenuEntry[] => {
    const items: ContextMenuEntry[] = [
      {
        id: "inspect",
        label: "Inspect Task",
        icon: <Eye className="h-3.5 w-3.5" />,
        onSelect: () => onSelectTask(task),
      },
    ];

    if (task.status === "ready") {
      items.push({
        id: "claim",
        label: "Claim Task",
        icon: <Play className="h-3.5 w-3.5" />,
        tone: "accent",
        onSelect: () => void onClaimTask(task),
      });
    }

    if (
      task.status === "claimed" ||
      task.status === "in_progress" ||
      task.status === "review"
    ) {
      items.push({
        id: "complete",
        label: "Complete with Evidence",
        icon: <CheckCircle2 className="h-3.5 w-3.5" />,
        tone: "accent",
        onSelect: () => onOpenComplete(task),
      });
      items.push({
        id: "release",
        label: "Release Lock",
        icon: <Unlock className="h-3.5 w-3.5" />,
        tone: "destructive",
        onSelect: () => void onReleaseLock(task.id),
      });
    }

    items.push({ type: "separator", id: "sep-1" });
    if (onEditInVault) {
      items.push({
        id: "vault",
        label: "Edit in Vault",
        icon: <FilePenLine className="h-3.5 w-3.5" />,
        onSelect: () => onEditInVault(task.id.toLowerCase()),
      });
    }
    items.push({
      id: "graph",
      label: "Open in Graph",
      icon: <Network className="h-3.5 w-3.5" />,
      onSelect: () => onNavigateToGraphNode(task.id.toLowerCase()),
    });
    items.push({
      id: "copy-id",
      label: "Copy Task ID",
      icon: <Copy className="h-3.5 w-3.5" />,
      onSelect: () => {
        if (navigator.clipboard?.writeText) {
          void navigator.clipboard.writeText(task.id);
        }
      },
    });

    return items;
  };

  return (
    <div className="flex min-w-0 flex-col gap-3 lg:h-full lg:min-w-max">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 lg:sticky lg:left-0 lg:w-fit">
        <Button type="button" size="sm" variant={attentionOnly ? "secondary" : "outline"}
          aria-pressed={attentionOnly} onClick={() => {
            setAttentionOnly((value) => !value);
            setMobileStatus("all");
          }}>
          <Bell className="h-3.5 w-3.5" aria-hidden="true" />
          Needs attention
          <span className="font-mono tabular-nums" aria-hidden="true">{attentionTasks.length}</span>
        </Button>
        <div className="flex min-w-0 flex-1 items-center gap-2 lg:hidden">
          <label htmlFor="board-status" className="text-[13px] font-medium text-hm-ink">Status</label>
          <select
            id="board-status"
            value={mobileStatus}
            onChange={(event) => setMobileStatus(event.target.value)}
            className="min-h-9 min-w-0 flex-1 rounded-md border border-hm-border bg-hm-surface px-2.5 text-[13px] text-hm-ink"
          >
            <option value="all">All statuses ({visibleTasks.length})</option>
            {COLUMNS.map((column) => (
              <option key={column.status} value={column.status}>
                {column.label} ({visibleTasks.filter((task) => task.status === column.status).length})
              </option>
            ))}
          </select>
        </div>
      </div>
      {attentionOnly && !visibleTasks.some((task) => mobileStatus === "all" || task.status === mobileStatus) && (
        <p role="status" className="rounded-md border border-dashed border-hm-border p-5 text-center text-[13px] text-hm-ink-muted">
          {missingReview && checking ? "Checking pull request status…"
            : missingReview ? "Review status is unavailable for some tasks."
              : "No tasks need attention in this view."}
        </p>
      )}
      <div className="flex min-w-0 flex-col gap-3.5 lg:min-h-0 lg:flex-1 lg:flex-row lg:items-stretch">
        {COLUMNS.map((col) => {
          const colTasks = visibleTasks.filter((t) => t.status === col.status);
          if (attentionOnly && !colTasks.length) return null;
          return (
            <section
              key={col.status}
              aria-label={`${col.label} column`}
              className={`w-full min-w-0 shrink-0 flex-col rounded-[10px] border border-hm-border bg-hm-subtle/70 p-2.5 lg:flex lg:h-full lg:min-h-[280px] lg:w-[276px] ${mobileStatus === "all" || mobileStatus === col.status ? "flex" : "hidden"}`}
            >
              <header className="mb-2.5 flex items-center justify-between px-1">
                <span className="truncate text-[12px] font-medium text-hm-ink-muted">
                  {col.label}
                </span>
                <span className="shrink-0 rounded border border-hm-border bg-hm-surface px-1.5 py-0.5 font-mono text-[11px] font-medium text-hm-ink-muted tabular-nums">
                  {colTasks.length}
                </span>
              </header>

              <ScrollArea className="min-h-0 lg:flex-1" viewportClassName="h-auto lg:h-full">
                <div className="flex min-h-full flex-col gap-2 p-0.5">
                {colTasks.length === 0 ? (
                  <div className="flex flex-1 items-center justify-center rounded-[6px] border border-dashed border-hm-border px-3 py-6 text-center text-[12px] text-hm-ink-muted">
                    No tasks in {col.label.toLowerCase()}
                  </div>
                ) : (
                  colTasks.map((task) => {
                    const tier = TIER_LABEL[task.complexity];
                    const isSelected = selectedTaskId === task.id;
                    const leaseText = formatLeaseRemaining(
                      task.leaseExpiresAt,
                      nowMs
                    );
                    const attention = attentionByTask.get(task.id);
                    const review = attention?.review;
                    const isDimmed =
                      hoveredCluster !== null &&
                      task.clusterSlug !== hoveredCluster;

                    return (
                      <div
                        key={task.id}
                        className="hm-task-card-wrap min-w-0"
                        onContextMenu={(e) =>
                          contextMenu.openAtPoint(
                            e,
                            `Actions for ${task.id}`,
                            task,
                            buildMenuItems(task)
                          )
                        }
                      >
                        <div
                          onClick={() => onSelectTask(task)}
                          onMouseEnter={() => setHoveredCluster(task.clusterSlug)}
                          onMouseLeave={() => setHoveredCluster(null)}
                          className={`group relative cursor-pointer rounded-[8px] border bg-hm-surface p-3 transition-[border-color,opacity,transform] duration-150 overflow-hidden ${
                            isSelected
                              ? "border-hm-accent ring-1 ring-inset ring-hm-accent"
                              : "border-hm-border hover:border-hm-border-strong"
                          } ${isDimmed ? "opacity-45" : "opacity-100"}`}
                        >
                          <div className="flex items-center justify-between gap-2 min-w-0">
                            <a
                              href={dashboardPath({ tab: "board", taskId: task.id })}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (!isDashboardNavigation(e)) return;
                                e.preventDefault();
                                onSelectTask(task);
                              }}
                              className="min-w-0 truncate font-mono text-[12px] font-semibold text-hm-ink hover:text-hm-accent cursor-pointer"
                            >
                              {task.id}
                            </a>
                            <div className="flex shrink-0 items-center gap-1">
                              <Badge tone={tier.tone}>{tier.text}</Badge>
                              <button
                                type="button"
                                aria-label={`Actions for ${task.id}`}
                                aria-haspopup="menu"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  contextMenu.openForElement(
                                    e.currentTarget,
                                    `Actions for ${task.id}`,
                                    task,
                                    buildMenuItems(task)
                                  );
                                }}
                                className="inline-flex h-6 w-6 items-center justify-center rounded-[6px] text-hm-ink-muted hover:bg-hm-subtle hover:text-hm-ink cursor-pointer"
                              >
                                <MoreHorizontal className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          <p
                            className="mt-1.5 break-words line-clamp-3 text-[13px] font-medium leading-[1.4] text-hm-ink"
                            title={task.title}
                          >
                            {task.title}
                          </p>

                          <div className="mt-2.5 flex min-w-0 flex-wrap items-center gap-1.5">
                            {task.clusterSlug && (
                              <span
                                className="max-w-full truncate rounded bg-hm-cobalt-tint px-1.5 py-0.5 font-mono text-[11px] text-hm-cobalt-ink"
                                title={`[[${task.clusterSlug}]]`}
                              >
                                [[{task.clusterSlug}]]
                              </span>
                            )}
                            {task.status === "backlog" && (
                              <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-hm-ink-muted">
                                <Lock className="h-3 w-3" />
                                Blocked
                              </span>
                            )}
                            {attention?.leaseExpired && <Badge tone="amber">Lease expired</Badge>}
                            {attention?.resume && (
                              <button type="button"
                                className="rounded-md focus-visible:outline-2 focus-visible:outline-hm-accent"
                                aria-label={`Open resume instructions for ${task.id}`}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  (onOpenResume ?? onSelectTask)(task);
                                }}>
                                <Badge tone="accent" className="underline underline-offset-2">Resume available</Badge>
                              </button>
                            )}
                            {attention?.manualReview && <Badge tone="amber">Review needed</Badge>}
                            {task.status === "done" && task.evidence && (
                              <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-hm-accent">
                                <CheckCircle2 className="h-3 w-3" />
                                Verified
                              </span>
                            )}
                          </div>

                          {task.status === "review" && review && (
                            <TaskReviewBadges review={review} />
                          )}

                          {task.assignee && (
                            <div className="mt-2.5 flex min-w-0 items-center justify-between gap-2 border-t border-hm-border pt-2 text-[12px] text-hm-ink-muted">
                              <span
                                className="inline-flex min-w-0 flex-1 items-center gap-1.5 font-medium text-hm-ink"
                                title={task.assignee}
                              >
                                <span className="h-2 w-2 shrink-0 rounded-full bg-hm-amber" />
                                <span className="truncate">{task.assignee}</span>
                              </span>
                              {leaseText && !attention?.leaseExpired && (
                                <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[11px] tabular-nums text-hm-amber">
                                  <Clock className="h-3 w-3" />
                                  {leaseText}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
                </div>
              </ScrollArea>
            </section>
          );
        })}
      </div>

      <ContextMenuSurface state={contextMenu.state} onClose={contextMenu.close} />
    </div>
  );
}
