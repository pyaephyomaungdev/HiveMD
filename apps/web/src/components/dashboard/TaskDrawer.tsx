import {
  ArrowRightLeft,
  CheckCircle2,
  FilePenLine,
  FolderLock,
  GitCommitHorizontal,
  Lock,
  Play,
  Terminal,
  Trash2,
  Unlock,
  X,
} from "lucide-react";
import { TaskActivity } from "@/components/dashboard/TaskActivity";
import { ScrollTextarea } from "@/components/ui/scroll-textarea";
import { useEffect, useState, type FormEvent } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownSelect } from "@/components/ui/dropdown-menu";
import { MarkdownView } from "@/components/ui/markdown-view";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { TaskComplexity, TaskDetails, TaskGitDiff, TaskItem, TaskPullRequestDetails } from "@/data/types";

export interface TaskDrawerProps {
  task: TaskItem | null;
  resumeRequest?: number;
  fetchTaskDetails: (taskId: string) => Promise<TaskDetails>;
  fetchTaskGitDiff: (taskId: string) => Promise<TaskGitDiff>;
  fetchTaskPullRequest: (taskId: string, linkId: string) => Promise<TaskPullRequestDetails>;
  onClose: () => void;
  onClaim: (task: TaskItem) => Promise<void>;
  onHandoff: (
    taskId: string,
    notes: string,
    nextComplexity?: TaskComplexity
  ) => Promise<void>;
  onOpenComplete: (task: TaskItem) => void;
  onReleaseLock: (taskId: string) => Promise<void>;
  onDeleteTask?: (taskId: string) => Promise<void>;
  onNavigateToGraphNode: (slug: string) => void;
  onEditInVault?: (slug: string) => void;
}

export function TaskDrawer({
  task,
  resumeRequest,
  fetchTaskDetails,
  fetchTaskGitDiff,
  fetchTaskPullRequest,
  onClose,
  onClaim,
  onHandoff,
  onOpenComplete,
  onReleaseLock,
  onDeleteTask,
  onNavigateToGraphNode,
  onEditInVault,
}: TaskDrawerProps) {
  const [details, setDetails] = useState<TaskDetails | null>(null);
  const [detailsError, setDetailsError] = useState(false);
  const dependencies = details?.dependencies ?? [];
  const scope = details?.scope ?? [];
  const markdown = details?.markdown ?? null;
  const [loading, setLoading] = useState(false);
  const [handoffOpen, setHandoffOpen] = useState(false);
  const [handoffNotes, setHandoffNotes] = useState("");
  const [nextComplexity, setNextComplexity] = useState<TaskComplexity | "">("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const taskId = task?.id ?? null;

  useEffect(() => {
    setHandoffOpen(false);
    setHandoffNotes("");
    setNextComplexity("");
    setConfirmDelete(false);
    setDeleting(false);
    setActionError(null);
  }, [taskId]);

  useEffect(() => {
    if (!taskId) return;
    let active = true;
    let inFlight = false;
    const refresh = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const next = await fetchTaskDetails(taskId);
        if (!active) return;
        setDetails(next);
        setDetailsError(false);
      } catch {
        if (active) setDetailsError(true);
      } finally {
        inFlight = false;
        if (active) setLoading(false);
      }
    };
    setLoading(true);
    void refresh();
    const timer = window.setInterval(() => void refresh(), 10_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [fetchTaskDetails, taskId, task?.status]);

  if (!task) return null;

  const complexityOptions = [
    { value: "" as const, label: `Keep (${task.complexity})` },
    { value: "low" as const, label: "Low (Tier 1)" },
    { value: "medium" as const, label: "Medium (Tier 2)" },
    { value: "high" as const, label: "High (Tier 3)" },
  ];

  return (
    <aside
      aria-label={`Inspector for ${task.id}`}
      className="hm-inspector-wrap flex h-full flex-col overflow-hidden bg-hm-surface"
    >
      <div className="flex shrink-0 items-start justify-between gap-3 border-b border-hm-border px-4 py-3.5">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[12px] font-semibold text-hm-ink">
              {task.id}
            </span>
            <Badge
              tone={
                task.status === "done"
                  ? "accent"
                  : task.status === "claimed" || task.status === "in_progress"
                    ? "amber"
                    : "neutral"
              }
            >
              {task.status}
            </Badge>
          </div>
          <h2 className="mt-1 break-words text-[16px] font-semibold leading-snug text-hm-ink">
            {task.title}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close task inspector"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] text-hm-ink-muted hover:bg-hm-subtle hover:text-hm-ink cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <ScrollArea className="flex-1 min-h-0">
        <div className="space-y-4 p-4">
        {/* Metadata Grid */}
        <dl className="grid grid-cols-2 gap-2.5 rounded-[8px] border border-hm-border bg-hm-canvas p-3 text-[12px]">
          <div className="min-w-0">
            <dt className="text-hm-ink-muted">Complexity</dt>
            <dd className="mt-0.5 truncate font-medium capitalize text-hm-ink">
              {task.complexity}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-hm-ink-muted">Assignee</dt>
            <dd
              className="mt-0.5 truncate font-mono text-hm-ink"
              title={task.assignee ?? "unassigned"}
            >
              {task.assignee ?? "unassigned"}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-hm-ink-muted">Cluster</dt>
            <dd className="mt-0.5 truncate font-mono text-hm-cobalt">
              {task.clusterSlug ? (
                <button
                  type="button"
                  onClick={() => onNavigateToGraphNode(task.clusterSlug!)}
                  className="max-w-full truncate hover:underline cursor-pointer"
                  title={`[[${task.clusterSlug}]]`}
                >
                  [[{task.clusterSlug}]]
                </button>
              ) : (
                "—"
              )}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-hm-ink-muted">Resolved Model</dt>
            <dd
              className="mt-0.5 truncate font-mono text-hm-ink"
              title={task.resolvedModel ?? "auto"}
            >
              {task.resolvedModel ?? "auto"}
            </dd>
          </div>
        </dl>

        {/* Dependencies */}
        {dependencies.length > 0 && (
          <div className="min-w-0">
            <h3 className="text-[12px] font-medium text-hm-ink-muted">
              Depends On
            </h3>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {dependencies.map((dep) => (
                <button
                  key={dep}
                  type="button"
                  onClick={() => onNavigateToGraphNode(dep.toLowerCase())}
                  className="max-w-full truncate rounded bg-hm-cobalt-tint px-2 py-0.5 font-mono text-[12px] text-hm-cobalt hover:underline cursor-pointer"
                >
                  [[{dep}]]
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Path scope (path lock) */}
        {scope.length > 0 && (
          <div className="min-w-0">
            <h3 className="flex items-center gap-1.5 text-[12px] font-medium text-hm-ink-muted">
              <FolderLock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Scope
            </h3>
            <ul className="mt-1.5 flex flex-wrap gap-1.5" aria-label="Task scope paths">
              {scope.map((p) => (
                <li
                  key={p}
                  className="max-w-full truncate rounded border border-hm-border bg-hm-surface px-2 py-0.5 font-mono text-[12px] text-hm-ink"
                  title={p}
                >
                  {p}
                </li>
              ))}
            </ul>
            <p className="mt-1.5 text-[12px] text-hm-ink-muted">
              {task.status === "claimed" || task.status === "in_progress"
                ? `Locked by ${task.assignee ?? "an agent"}: other tasks touching these paths wait until this one is done or released.`
                : "Locked while this task is claimed, so agents never edit the same files at once."}
            </p>
          </div>
        )}

        {/* Verified Evidence Card */}
        {task.evidence && (
          <div className="rounded-[8px] border border-hm-accent-border bg-hm-accent-tint/50 p-3 space-y-2 overflow-hidden">
            <div className="flex items-center gap-1.5 text-[13px] font-semibold text-hm-accent">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>Verified Evidence</span>
            </div>
            {task.evidence.git_commit && (
              <div className="flex min-w-0 items-start gap-2 text-[12px] text-hm-ink">
                <GitCommitHorizontal className="mt-0.5 h-3.5 w-3.5 shrink-0 text-hm-accent" />
                <div className="min-w-0 flex-1 break-words">
                  <span className="font-mono font-semibold">
                    {task.evidence.git_commit.commitSha.slice(0, 7)}
                  </span>
                  {task.evidence.git_commit.subject && (
                    <span className="ml-1.5 text-hm-ink-muted">
                      {task.evidence.git_commit.subject}
                    </span>
                  )}
                </div>
              </div>
            )}
            {task.evidence.test_output && (
              <div className="flex min-w-0 items-start gap-2 text-[12px] text-hm-ink">
                <Terminal className="mt-0.5 h-3.5 w-3.5 shrink-0 text-hm-accent" />
                <div className="min-w-0 flex-1 break-words">
                  <span className="font-mono">{task.evidence.test_output.command}</span>
                  <span className="ml-1.5 text-hm-ink-muted">
                    → {task.evidence.test_output.summary}
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

        {detailsError && <p role="status" className="text-[12px] text-hm-ink-muted">Task activity could not refresh. Retrying shortly.</p>}
        {details && (
          <TaskActivity
            task={task}
            resumeRequest={resumeRequest}
            checkpoints={details.checkpoints}
            scope={scope}
            git={details.git}
            fetchDiff={fetchTaskGitDiff}
            pullRequests={details.pullRequests}
            events={details.events}
            fetchPullRequest={fetchTaskPullRequest}
          />
        )}

        {/* Markdown Body */}
        <div className="min-w-0">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="text-[12px] font-medium text-hm-ink-muted">
              Markdown Source
            </h3>
            {onEditInVault && (
              <button
                type="button"
                onClick={() => onEditInVault(task.id.toLowerCase())}
                className="inline-flex items-center gap-1 text-[12px] font-medium text-hm-cobalt hover:underline cursor-pointer"
              >
                <FilePenLine className="h-3 w-3" />
                Edit in Vault
              </button>
            )}
          </div>
          {loading ? (
            <div className="h-24 animate-pulse rounded-[8px] bg-hm-subtle" />
          ) : markdown ? (
            <ScrollArea
              orientation="horizontal"
              className="rounded-[8px] border border-hm-border bg-hm-canvas"
            >
              <div className="p-3">
                <MarkdownView
                  markdown={markdown}
                  onSelectWikilink={onNavigateToGraphNode}
                />
              </div>
            </ScrollArea>
          ) : (
            <p className="text-[13px] text-hm-ink-muted">
              No Markdown content available.
            </p>
          )}
        </div>
        </div>
      </ScrollArea>

      {/* Inline Handoff Form */}
      {actionError && (
        <div className="shrink-0 border-t border-hm-danger/30 bg-hm-danger/10 px-4 py-2 text-[12px] text-hm-danger">
          {actionError}
        </div>
      )}
      {handoffOpen && (
        <form
          onSubmit={async (e: FormEvent) => {
            e.preventDefault();
            if (!handoffNotes.trim()) return;
            setActionError(null);
            try {
              await onHandoff(
                task.id,
                handoffNotes.trim(),
                nextComplexity || undefined
              );
              setHandoffOpen(false);
              setHandoffNotes("");
            } catch (err) {
              setActionError(
                err instanceof Error ? err.message : "Failed to hand off task"
              );
            }
          }}
          className="shrink-0 space-y-2.5 border-t border-hm-border bg-hm-canvas p-4"
        >
          <label
            htmlFor="hm-handoff-notes"
            className="block text-[12px] font-medium text-hm-ink"
          >
            Handoff Notes
          </label>
          <ScrollTextarea
            id="hm-handoff-notes"
            rows={2}
            value={handoffNotes}
            onChange={(e) => setHandoffNotes(e.target.value)}
            placeholder="Summarize current progress and next steps..."
            className="w-full"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <DropdownSelect
              value={nextComplexity}
              onChange={setNextComplexity}
              options={complexityOptions}
              ariaLabel="Next complexity"
              className="w-40"
            />
            <div className="flex gap-1.5">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setHandoffOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm">
                Send Handoff
              </Button>
            </div>
          </div>
        </form>
      )}

      {/* Inline Delete Confirmation */}
      {confirmDelete && onDeleteTask && (
        <div className="shrink-0 space-y-2 border-t border-hm-danger/30 bg-hm-danger/5 px-4 py-3">
          <p className="text-[12px] text-hm-ink">
            Delete <span className="font-mono font-semibold">{task.id}</span>?
            {(task.status === "claimed" || task.status === "in_progress") && (
              <span className="ml-1 font-medium text-hm-danger">
                Currently active ({task.assignee ?? "claimed"}).
              </span>
            )}
            {" "}Its Markdown file is moved to <span className="font-mono">.hivemark/trash/</span>.
          </p>
          <div className="flex items-center justify-end gap-1.5">
            <Button
              variant="outline"
              size="sm"
              disabled={deleting}
              onClick={() => setConfirmDelete(false)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              disabled={deleting}
              onClick={async () => {
                setDeleting(true);
                setActionError(null);
                try {
                  await onDeleteTask(task.id);
                  onClose();
                } catch (err) {
                  setActionError(
                    err instanceof Error ? err.message : "Failed to delete task"
                  );
                } finally {
                  setDeleting(false);
                }
              }}
            >
              <Trash2 className="h-3.5 w-3.5" />
              {deleting ? "Deleting..." : "Confirm Delete"}
            </Button>
          </div>
        </div>
      )}

      {/* Footer Actions */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-hm-border bg-hm-subtle/50 px-4 py-3">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          {task.status === "backlog" && (
            <div className="flex min-w-0 items-start gap-2 text-[12px] leading-snug text-hm-ink-muted">
              <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-hm-ink-muted" />
              <span className="min-w-0 break-words">
                {dependencies.length > 0
                  ? `Blocked by ${dependencies.map((d) => `[[${d}]]`).join(", ")} — auto-unlocks when done`
                  : "In backlog — waiting for dependencies to complete"}
              </span>
            </div>
          )}
          {task.status === "ready" && (
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setActionError(null);
                void onClaim(task).catch((err) =>
                  setActionError(
                    err instanceof Error ? err.message : "Failed to claim task"
                  )
                );
              }}
            >
              <Play className="h-3.5 w-3.5" />
              Claim Task
            </Button>
          )}
          {(task.status === "claimed" ||
            task.status === "in_progress" ||
            task.status === "review") && (
            <>
              <Button
                variant="primary"
                size="sm"
                onClick={() => onOpenComplete(task)}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Complete with Evidence
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setHandoffOpen((v) => !v)}
              >
                <ArrowRightLeft className="h-3.5 w-3.5" />
                Handoff
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setActionError(null);
                  void onReleaseLock(task.id).catch((err) =>
                    setActionError(
                      err instanceof Error
                        ? err.message
                        : "Failed to release lock"
                    )
                  );
                }}
              >
                <Unlock className="h-3.5 w-3.5" />
                Release Lock
              </Button>
            </>
          )}
          {task.status === "done" && (
            <div className="flex min-w-0 items-center gap-2 text-[12px] font-medium text-hm-accent">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span>Completed with verified evidence</span>
            </div>
          )}
        </div>
        {onDeleteTask && (
          <button
            type="button"
            onClick={() => setConfirmDelete((v) => !v)}
            aria-label={`Delete ${task.id}`}
            title={`Delete ${task.id}`}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] text-hm-ink-muted hover:bg-hm-danger/10 hover:text-hm-danger cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </aside>
  );
}
