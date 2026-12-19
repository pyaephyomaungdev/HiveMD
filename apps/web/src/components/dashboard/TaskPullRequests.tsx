import { useCallback, useEffect, useState } from "react";
import { CI_LABELS, REVIEW_LABELS } from "./TaskReviewBadges";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { TaskPullRequest, TaskPullRequestDetails, TaskPullRequestReview } from "@/data/types";

type LoadDetails = (id: string) => Promise<TaskPullRequestDetails>;

export function TaskPullRequests({ taskId, links, load }: { taskId: string; links: TaskPullRequest[]; load: LoadDetails }) {
  return (
    <section aria-label="Pull requests" className="space-y-2 border-t border-hm-border pt-3">
      <h3 className="text-[13px] font-semibold text-hm-ink">Pull requests</h3>
      {links.length > 0 ? (
        <ul className="divide-y divide-hm-border">
          {links.map((link, index) => <PullRequestEntry key={link.id} taskId={taskId} link={link} load={load} autoCheck={index === 0} />)}
        </ul>
      ) : (
        <p className="text-[12px] text-hm-ink-muted">No pull requests linked. Agents can attach one with <code>link_task_pull_request</code>.</p>
      )}
    </section>
  );
}

type PullRequestSummary = Omit<TaskPullRequestReview, "url">;

function PullRequestEntry({ taskId, link, load, autoCheck }: {
  taskId: string; link: TaskPullRequest; load: LoadDetails; autoCheck: boolean;
}) {
  const [summary, setSummary] = useState<PullRequestSummary>();
  const [checking, setChecking] = useState(autoCheck);
  const [preferDetailsStatus, setPreferDetailsStatus] = useState(false);
  const refreshSummary = useCallback(async (signal?: AbortSignal, force = false) => {
    setChecking(true);
    try {
      const response = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/pull-requests/${encodeURIComponent(link.id)}/status${force ? "?refresh=1" : ""}`, { signal });
      if (!response.ok) throw new Error("Could not check PR status.");
      const next = await response.json() as PullRequestSummary;
      if (!signal?.aborted) {
        setSummary(next);
        if (!next.stale && next.status !== "unavailable") setPreferDetailsStatus(false);
      }
    } catch {
      if (!signal?.aborted) {
        setSummary((current) => current?.checkedAt ? { ...current, stale: true } : { status: "unavailable", stale: true });
      }
    } finally {
      if (!signal?.aborted) setChecking(false);
    }
  }, [link.id, taskId]);

  useEffect(() => {
    if (!autoCheck) return;
    const controller = new AbortController();
    void refreshSummary(controller.signal);
    return () => controller.abort();
  }, [autoCheck, refreshSummary]);

  const snapshot = link.snapshot && (!summary?.checkedAt || (link.snapshot.checkedAt ?? "") > summary.checkedAt)
    ? link.snapshot
    : summary;
  const ci = snapshot?.ci && CI_LABELS[snapshot.ci];
  const review = snapshot?.review && REVIEW_LABELS[snapshot.review];
  const [details, setDetails] = useState<TaskPullRequestDetails>();
  const prStatus = preferDetailsStatus || snapshot?.status === "unavailable"
    ? details?.status ?? snapshot?.status
    : snapshot?.status ?? details?.status;
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const refresh = async () => {
    setLoading(true);
    setFailed(false);
    try {
      setDetails(await load(link.id));
      setPreferDetailsStatus(true);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  };

  const label = link.url.replace("https://github.com/", "").replace("/pull/", "#");
  const repositoryUrl = link.url.split("/pull/")[0];

  return (
    <li className="space-y-2 break-words py-2 text-[12px] text-hm-ink-muted">
      <div className="flex flex-wrap items-center gap-x-2">
        <a href={link.url} target="_blank" rel="noreferrer" className="font-medium text-hm-ink underline underline-offset-2">{label}</a>
        {prStatus && (
          <Badge tone={prStatus === "merged" ? "accent" : "neutral"} className="capitalize">
            {prStatus === "unavailable" ? "Status unavailable" : prStatus}
          </Badge>
        )}
        {ci && <Badge tone={ci.tone}>{ci.label}</Badge>}
        {review && <Badge tone={review.tone}>{review.label}</Badge>}
      </div>
      <p>Linked by {link.agentId}</p>
      {snapshot?.checkedAt && (
        <p>Last checked <time dateTime={snapshot.checkedAt}>{new Date(snapshot.checkedAt).toLocaleString()}</time>
          {(snapshot.stale || (summary?.stale && !summary.checkedAt)) && " · Last known"}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" disabled={checking} onClick={() => void refreshSummary(undefined, true)}>
          {checking ? "Checking GitHub status…" : snapshot?.checkedAt ? "Check status again" : "Check status"}
        </Button>
        <Button variant="outline" size="sm" disabled={loading} onClick={() => void refresh()}>
          {loading ? "Loading GitHub details…" : details ? "Refresh GitHub details" : "Load GitHub details"}
        </Button>
      </div>
      {failed && <p role="status">GitHub details are unavailable. Check repository access or try again.</p>}
      {details && (
        <div className="space-y-2">
          <p className="text-hm-ink">{details.title}</p>
          {details.mergeSha && (
            <p>
              Merged into <code>{details.base}</code>{details.mergedAt && <> · <time dateTime={details.mergedAt}>{new Date(details.mergedAt).toLocaleString()}</time></>} ·{" "}
              <a href={`${repositoryUrl}/commit/${details.mergeSha}`} target="_blank" rel="noreferrer" className="underline underline-offset-2">View merge commit</a>
            </p>
          )}
          <details open>
            <summary className="cursor-pointer font-medium text-hm-ink">CI on PR head · <code>{details.headSha.slice(0, 8)}</code></summary>
            {details.checks.length > 0 && (
              <ul className="mt-1 space-y-1">
                {details.checks.map((check, i) => <li key={i}>{check.name} · <span className="capitalize">{check.result.replaceAll("_", " ")}</span></li>)}
              </ul>
            )}
            {details.checksIncomplete
              ? <p>Some CI results are unavailable or omitted. View all checks on GitHub.</p>
              : details.checks.length === 0 && <p>No checks reported.</p>}
          </details>
          <FileList label="Pull request files" files={details.files} incomplete={details.filesIncomplete} href={`${link.url}/files`} />
          {details.mergeSha && (
            <FileList label="Files in recorded merge commit" files={details.mergeFiles ?? []}
              incomplete={details.mergeFilesIncomplete} href={`${repositoryUrl}/commit/${details.mergeSha}`} />
          )}
        </div>
      )}
    </li>
  );
}

function FileList({ label, files, incomplete, href }: {
  label: string;
  files: TaskPullRequestDetails["files"];
  incomplete: boolean;
  href: string;
}) {
  return (
    <details>
      <summary className="cursor-pointer font-medium text-hm-ink">{label} · {files.length}{incomplete ? "+" : ""}</summary>
      {files.length > 0 && (
        <ul className="my-1 space-y-0.5">
          {files.map((file) => <li key={file.path}><code>{file.path}</code> · {file.status}</li>)}
        </ul>
      )}
      <a href={href} target="_blank" rel="noreferrer" className="underline underline-offset-2">View diff on GitHub</a>
    </details>
  );
}
