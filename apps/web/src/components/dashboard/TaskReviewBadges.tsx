import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import type { TaskItem, TaskPullRequestReview } from "@/data/types";

type Reviews = Record<string, TaskPullRequestReview>;

export function useTaskReviews(tasks: TaskItem[], live: boolean) {
  const [reviews, setReviews] = useState<Reviews>({});
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState<Record<string, number>>({});
  const key = live ? JSON.stringify(tasks.filter((task) => task.status === "review")
    .map((task) => [task.id, task.version] as const).sort(([a], [b]) => a.localeCompare(b))) : "[]";
  useEffect(() => {
    const entries = JSON.parse(key) as [string, number][];
    if (!entries.length) return;
    const controller = new AbortController();
    let loading = false;
    const refresh = async () => {
      if (loading || document.visibilityState === "hidden") return;
      loading = true;
      setChecking(true);
      try {
        for (let offset = 0; offset < entries.length; offset += 8) {
          const batch = entries.slice(offset, offset + 8);
          const params = new URLSearchParams({ tasks: batch.map(([id]) => id).join(",") });
          const response = await fetch(`/api/tasks/review-status?${params}`, { signal: controller.signal });
          if (!response.ok) continue;
          const result = await response.json() as { reviews: Reviews };
          if (controller.signal.aborted) return;
          setReviews((previous) => {
            const next = { ...previous };
            for (const [id] of batch) delete next[id];
            return { ...next, ...result.reviews };
          });
          setChecked((previous) => ({ ...previous, ...Object.fromEntries(batch) }));
        }
      } catch {
        // Preserve the last view during a request failure.
      } finally {
        loading = false;
        if (!controller.signal.aborted) setChecking(false);
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 120_000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [key]);
  return { reviews: live ? reviews : {}, checked, checking };
}

const PR_LABELS = {
  draft: "Draft PR",
  open: "Open PR",
  closed: "PR closed",
  merged: "PR merged",
  unavailable: "GitHub unavailable",
} as const;

export const CI_LABELS = {
  failed: { label: "CI failed", tone: "crimson" },
  pending: { label: "CI pending", tone: "amber" },
  passed: { label: "CI passed", tone: "accent" },
  none: { label: "No CI checks", tone: "neutral" },
  unknown: { label: "CI unavailable", tone: "neutral" },
} as const;

export const REVIEW_LABELS = {
  needed: { label: "Review needed", tone: "amber" },
  changes_requested: { label: "Changes requested", tone: "crimson" },
  approval_recorded: { label: "Approval recorded", tone: "accent" },
  unknown: { label: "Review unavailable", tone: "neutral" },
} as const;

export function TaskReviewBadges({ review }: { review: TaskPullRequestReview }) {
  const ci = review.ci && CI_LABELS[review.ci];
  const approval = review.review && REVIEW_LABELS[review.review];

  return (
    <div aria-label="Pull request status" className="mt-2 flex flex-wrap items-center gap-1.5">
      <a href={review.url} target="_blank" rel="noreferrer" onClick={(event) => event.stopPropagation()}
        className="rounded-md focus-visible:outline-2 focus-visible:outline-hm-accent">
        <Badge tone={review.status === "merged" ? "accent" : "neutral"} className="underline underline-offset-2">
          {PR_LABELS[review.status]}
        </Badge>
      </a>
      {ci && <Badge tone={ci.tone}>{ci.label}</Badge>}
      {approval && <Badge tone={approval.tone}>{approval.label}</Badge>}
      {review.stale && <span className="text-[11px] text-hm-ink-muted">Last known</span>}
    </div>
  );
}
