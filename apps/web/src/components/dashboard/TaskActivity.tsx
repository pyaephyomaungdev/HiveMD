import { dashboardPath } from "@/lib/dashboard-route";
import { useState } from "react";
import { TaskPullRequests } from "./TaskPullRequests";
import { TaskResumeReadiness } from "./TaskResumeReadiness";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { TaskActivityEvent, TaskCheckpoint, TaskGitActivity, TaskGitDiff, TaskItem, TaskPullRequest, TaskPullRequestDetails } from "@/data/types";

interface TaskActivityProps {
  task: TaskItem;
  resumeRequest?: number;
  checkpoints: TaskCheckpoint[];
  git?: TaskGitActivity;
  fetchDiff: (taskId: string) => Promise<TaskGitDiff>;
  pullRequests?: TaskPullRequest[];
  events?: TaskActivityEvent[];
  fetchPullRequest: (taskId: string, linkId: string) => Promise<TaskPullRequestDetails>;
}

export function TaskActivity({ task, resumeRequest, checkpoints, git, fetchDiff, pullRequests = [], events = [], fetchPullRequest }: TaskActivityProps) {
  const latest = checkpoints[0];
  const [diff, setDiff] = useState<TaskGitDiff | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);
  const [diffError, setDiffError] = useState(false);

  const loadDiff = async () => {
    setDiffLoading(true);
    setDiffError(false);
    try {
      setDiff(await fetchDiff(task.id));
    } catch {
      setDiffError(true);
    } finally {
      setDiffLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      <section aria-label="Agent activity" className="space-y-3 border-t border-hm-border pt-3">
        <h3 className="text-[13px] font-semibold text-hm-ink">Agent activity</h3>
        {latest ? (
          <>
            <CheckpointEntry checkpoint={latest} />
            {checkpoints.length > 1 && (
              <details>
                <summary className="cursor-pointer text-[12px] font-medium text-hm-ink-muted">
                  Checkpoint history · {checkpoints.length}
                </summary>
                <ol className="mt-2 divide-y divide-hm-border border-y border-hm-border">
                  {checkpoints.slice(1).map((checkpoint) => (
                    <li className="py-2" key={checkpoint.id}><CheckpointEntry checkpoint={checkpoint} /></li>
                  ))}
                </ol>
              </details>
            )}
            <TaskResumeReadiness task={task} checkpoints={checkpoints} openRequest={resumeRequest} />
          </>
        ) : <p className="text-[12px] text-hm-ink-muted">No checkpoints yet. Agents can save one with <code>report_progress</code>.</p>}
        {events.length > 0 && (
          <details>
            <summary className="cursor-pointer text-[12px] font-medium text-hm-ink-muted">Recent task events</summary>
            <ol className="mt-2 divide-y divide-hm-border">
              {events.map(({ id, action, agentId, createdAt, pullRequest, githubEvent }) => (
                <li key={id} className="break-words py-1.5 text-[12px] text-hm-ink-muted">
                  <span className="font-medium text-hm-ink">{EVENT_LABELS[action] ?? action}</span>
                  {" · "}{agentId}{" · "}{pullRequest && "Checked "}<time dateTime={createdAt}>{new Date(createdAt).toLocaleString()}</time>
                  {githubEvent && <div className="mt-1 break-words">
                    <p>{[githubEvent.event.replaceAll("_", " "), githubEvent.action, githubEvent.details.status, githubEvent.details.conclusion, githubEvent.details.review].filter(Boolean).join(" · ")}</p>
                    {githubEvent.details.headSha && <p className="break-all font-mono">Head {githubEvent.details.headSha}</p>}
                    {githubEvent.details.mergeSha && <p className="break-all font-mono">Merge {githubEvent.details.mergeSha}</p>}
                  </div>}
                  {pullRequest && (
                    <div className="mt-1 space-y-1">
                      <a href={pullRequest.url} target="_blank" rel="noreferrer" className="text-hm-accent hover:underline">{pullRequest.url.replace("https://github.com/", "").replace("/pull/", "#")}</a>
                      <div>{(["status", "ci", "review"] as const).filter((field) => pullRequest.snapshot[field] !== pullRequest.previous?.[field] && pullRequest.snapshot[field]).map((field) => (
                        <span key={field} className="mr-3">{field === "ci" ? "CI" : field === "review" ? "Review" : "PR"}: {pullRequest.previous?.[field] ? `${pullRequest.previous[field]} → ` : ""}{pullRequest.snapshot[field]?.replaceAll("_", " ")}</span>
                      ))}</div>
                      {pullRequest.snapshot.headSha && <div className="font-mono">Head {pullRequest.snapshot.headSha}</div>}
                      {pullRequest.snapshot.mergeSha && <div className="font-mono">Merge {pullRequest.snapshot.mergeSha}</div>}
                    </div>
                  )}
                </li>
              ))}
            </ol>
          </details>
        )}
      </section>

      <TaskPullRequests taskId={task.id} links={pullRequests} load={(id) => fetchPullRequest(task.id, id)} />

      <section aria-label="Git activity" className="space-y-2 border-t border-hm-border pt-3">
        <h3 className="text-[13px] font-semibold text-hm-ink">Git commits and diff</h3>
        {git ? (
          <>
            <p className="break-words text-[12px] text-hm-ink-muted">
              {git.branch && <code className="text-hm-ink">{git.branch}</code>}
              {git.headSha && <> · <code title={git.headSha}>{git.headSha.slice(0, 12)}</code></>}
              {git.dirty && <> · Uncommitted changes</>}
            </p>
            {git.source === "reported" && <p className="text-[12px] text-hm-ink-muted">Reported by the agent. Open the repository locally to inspect the patch.</p>}
            {git.commits.length > 0 && (
              <details open>
                <summary className="cursor-pointer text-[12px] font-medium">Commits · {git.commits.length}</summary>
                <ol className="mt-1 divide-y divide-hm-border">
                  {git.commits.map((commit) => (
                    <li key={commit.sha} className="flex gap-2 py-1.5 text-[12px]">
                      <code title={commit.sha} className="shrink-0 text-hm-accent">{commit.sha.slice(0, 8)}</code>
                      <span className="min-w-0 break-words">{commit.subject}</span>
                    </li>
                  ))}
                </ol>
              </details>
            )}
            {git.files.length > 0 && (
              <details>
                <summary className="cursor-pointer text-[12px] font-medium">Changed files · {git.files.length}</summary>
                <ul className="mt-1 space-y-1 break-words font-mono text-[12px] text-hm-ink-muted">
                  {git.files.map((file) => <li key={file}>{file}</li>)}
                </ul>
              </details>
            )}
            {git.truncated && <p className="text-[12px] text-hm-ink-muted">Showing a limited set of commits and files.</p>}
            {git.source === "local" && (
              <Button variant="outline" size="sm" disabled={diffLoading} onClick={() => void loadDiff()}>
                {diffLoading ? "Loading diff…" : diff ? "Refresh committed diff" : "View committed diff"}
              </Button>
            )}
            {diffError && <p role="status" className="text-[12px] text-hm-crimson-ink">Could not load the diff. Try again.</p>}
            {diff && (diff.patch ? (
              <>
                <ScrollArea orientation="both" className="rounded-md border border-hm-border bg-hm-canvas"
                  viewportClassName="max-h-72" viewportProps={{ tabIndex: 0, "aria-label": "Committed diff" }}>
                  <pre className="p-2.5 font-mono text-[12px]">{diff.patch}</pre>
                </ScrollArea>
                {diff.truncated && <p className="text-[12px] text-hm-ink-muted">Diff truncated. Open the worktree for the full patch.</p>}
              </>
            ) : <p className="text-[12px] text-hm-ink-muted">{diff.patch === "" ? "No committed differences." : "The patch could not be read from this checkout."}</p>)}
          </>
        ) : <p className="text-[12px] text-hm-ink-muted">No Git activity has been captured for this task.</p>}
      </section>
    </div>
  );
}

const EVENT_LABELS: Record<string, string> = {
  "task.created": "Task created",
  "task.claimed": "Task claimed",
  "task.worktree_started": "Worktree opened",
  "task.progress": "Checkpoint saved",
  "task.pull_request_linked": "Pull request linked",
  "task.pull_request_status_changed": "Pull request update",
  "task.github_webhook": "GitHub event",
  "task.handed_off": "Task handed off",
  "task.completed": "Task completed",
  "task.unlocked": "Task unlocked",
  "task.scope_violation": "Changes outside task scope",
  "lock.released": "Lease released",
  "lock.expired": "Lease expired",
};

function CheckpointEntry({ checkpoint }: { checkpoint: TaskCheckpoint }) {
  return (
    <div className="space-y-1 break-words text-[12px]">
      <p className="text-hm-ink-muted">
        <span className="capitalize">{checkpoint.stage}</span> · {checkpoint.agentId} · <time dateTime={checkpoint.createdAt}>{new Date(checkpoint.createdAt).toLocaleString()}</time>
      </p>
      <p className="text-[13px] text-hm-ink">{checkpoint.summary}</p>
      <p className="text-hm-ink-muted"><strong className="text-hm-ink">Next</strong> {checkpoint.next_step}</p>
      {checkpoint.context && (
        <div className="space-y-1 text-hm-ink-muted">
          {checkpoint.context.blocker && <p><strong className="text-hm-ink">Blocker</strong> {checkpoint.context.blocker}</p>}
          {!!checkpoint.context.decisions?.length && (
            <>
              <p className="font-medium text-hm-ink">Decisions</p>
              <ul className="list-disc pl-4">{checkpoint.context.decisions.map((decision, i) => <li key={i}>{decision}</li>)}</ul>
            </>
          )}
          {!!checkpoint.context.references?.length && (
            <>
              <p className="font-medium text-hm-ink">References</p>
              <ul className="list-disc pl-4">{checkpoint.context.references.map((reference, i) => <li key={i}><CheckpointReference reference={reference} /></li>)}</ul>
            </>
          )}
        </div>
      )}
      {checkpoint.git && (
        <p className="text-hm-ink-muted">
          {checkpoint.git.branch && <code>{checkpoint.git.branch}</code>}
          {checkpoint.git.commit_sha && <> · <code title={checkpoint.git.commit_sha}>{checkpoint.git.commit_sha.slice(0, 12)}</code></>}
          {checkpoint.git.dirty && <> · Uncommitted changes</>}
        </p>
      )}
      {!!checkpoint.tests?.length && (
        <ul className="space-y-1 text-hm-ink-muted">
          {checkpoint.tests.map((test, index) => (
            <li key={index}><code>{test.command}</code> · Exit {test.exit_code}{test.summary ? ` · ${test.summary}` : ""}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function CheckpointReference({ reference }: { reference: string }) {
  const trimmed = reference.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    return <a href={trimmed} target="_blank" rel="noreferrer" className="break-all text-hm-accent underline">{reference}</a>;
  }
  const wikilink = /^\[\[([^\]]+)\]\]$/.exec(trimmed);
  const target = (wikilink?.[1] ?? trimmed).split("|")[0];
  if (!target || (!wikilink && !/\.md(?:#|$)/i.test(target))) return <code>{reference}</code>;
  const [note, ...headingParts] = target.split("#");
  if (!note) return <code>{reference}</code>;
  return <a href={dashboardPath({ tab: "vault", note, heading: headingParts.join("#") || undefined })} className="break-words text-hm-accent underline">{reference}</a>;
}
