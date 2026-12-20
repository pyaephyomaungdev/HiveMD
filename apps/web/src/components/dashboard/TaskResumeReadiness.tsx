import { useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { getTaskRecoveryState } from "@/data/task-recovery";
import type { RemoteCommitVerification, TaskCheckpoint, TaskItem } from "@/data/types";

function describeReadiness(git: TaskCheckpoint["git"]) {
  if (git?.dirty) {
    return {
      label: "Local checkout required", tone: "amber",
      note: "This checkpoint includes uncommitted changes. Use the original checkout to recover them.",
    } as const;
  }
  if (!git?.commit_sha) {
    return {
      label: "Commit missing", tone: "amber",
      note: "The checkpoint has no recorded commit. Confirm the checkout with the previous agent before editing.",
    } as const;
  }
  if (git.dirty !== false) {
    return {
      label: "Checkout state unknown", tone: "amber",
      note: "Confirm whether the original checkout has uncommitted changes.",
    } as const;
  }
  if (!git.published_branch) {
    return {
      label: "Remote branch unverified", tone: "amber",
      note: "Check that the saved commit is on a branch the next agent can fetch.",
    } as const;
  }
  return {
    label: "Ready on another machine", tone: "accent",
    note: "The reporting agent verified the saved commit on a shared branch. The next agent needs access to that repository and this HiveMD workspace.",
  } as const;
}

const REMOTE_RESULTS: Record<RemoteCommitVerification["status"], { label: string; note: string }> = {
  verified: { label: "Commit verified", note: "The GitHub branch contains this checkpoint commit. The next agent still needs repository and workspace access." },
  branch_missing: { label: "Shared branch missing", note: "HiveMD can read the repository, but this branch no longer exists on GitHub." },
  access_required: { label: "Repository access needed", note: "HiveMD could not read this GitHub repository. Check the workspace repository setting and its read access." },
  commit_not_on_branch: { label: "Commit missing from branch", note: "The branch exists, but it does not contain the checkpoint commit." },
  repository_unconfigured: { label: "GitHub repository needed", note: "Set the workspace GitHub repository to verify this checkpoint." },
  checkpoint_incomplete: { label: "Checkpoint details missing", note: "Save a checkpoint with a valid commit SHA and shared branch name." },
  unavailable: { label: "Remote check unavailable", note: "GitHub could not complete the check. Try again." },
};

export function TaskResumeReadiness({ task, checkpoints, openRequest }: {
  task: TaskItem; checkpoints: TaskCheckpoint[]; openRequest?: number;
}) {
  const [open, setOpen] = useState(openRequest !== undefined);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (openRequest === undefined) return;
    setOpen(true);
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView?.({ block: "start" });
  }, [openRequest]);
  const [checkpointId, setCheckpointId] = useState("");
  const [stopped, setStopped] = useState(false);
  const [remoteCheck, setRemoteCheck] = useState<{ id: string; result?: RemoteCommitVerification }>();
  const checkController = useRef<AbortController | null>(null);
  useEffect(() => () => checkController.current?.abort(), []);
  const selected = checkpoints.find((item) => item.id === checkpointId) ?? checkpoints[0];
  if (!selected) return null;
  const { git } = selected;
  const readiness = describeReadiness(git);
  const checkoutNeedsConfirmation = git?.dirty !== false;
  const currentCheck = remoteCheck?.id === selected.id ? remoteCheck : undefined;
  const result = currentCheck?.result;
  const status = result && REMOTE_RESULTS[result.status];
  const checking = Boolean(currentCheck && !result);
  const verify = async () => {
    checkController.current?.abort();
    const controller = new AbortController();
    checkController.current = controller;
    setRemoteCheck({ id: selected.id });
    let result: RemoteCommitVerification = { status: "unavailable" };
    try {
      const response = await fetch(
        `/api/tasks/${encodeURIComponent(task.id)}/checkpoints/${encodeURIComponent(selected.id)}/remote`,
        { cache: "no-store", signal: controller.signal }
      );
      if (response.ok) result = await response.json() as RemoteCommitVerification;
    } catch {
      // A failed request is distinct from a verified missing branch or commit.
    }
    if (!controller.signal.aborted) setRemoteCheck({ id: selected.id, result });
  };
  const { active, claimable } = getTaskRecoveryState(task);
  const claimNote = claimable ? null
    : active ? "Wait for the current lease to be released or expire."
      : "The task must be ready before another agent can claim it.";
  const args = {
    task_id: task.id,
    checkpoint_id: selected.id,
    current_model: "auto",
    ...(stopped ? { previous_agent_stopped: true } : {}),
  };
  const instruction = [
    "Connect to the same HiveMD workspace and use the same project repository.",
    claimNote,
    status && result ? `Remote verification: ${status.label}. ${status.note}` : readiness.note,
    result?.repository ? `GitHub repository: ${result.repository}` : null,
    status && checkoutNeedsConfirmation ? readiness.note : null,
    git?.branch ? `Checkpoint branch: ${git.branch}` : null,
    git?.published_branch ? `Shared branch reported by the agent: ${git.published_branch}` : null,
    git?.commit_sha ? `Checkpoint commit: ${git.commit_sha}` : null,
    git?.published_branch && git.commit_sha
      ? "On another machine, fetch the shared branch and confirm it contains the checkpoint commit before resuming."
      : null,
    `Call HiveMD's resume_task with ${JSON.stringify(args)}.`,
    stopped ? null : "If HiveMD requires confirmation, verify the previous agent has stopped before retrying with previous_agent_stopped set to true.",
    "Verify the checkpoint commit and any required local changes before editing.",
    `Saved next step: ${selected.next_step}`,
  ].filter(Boolean).join("\n");

  return (
    <section aria-label="Resume readiness" className="space-y-2 border-t border-hm-border pt-3 text-[12px] text-hm-ink-muted">
      <div className="flex flex-wrap items-center gap-2">
        <h4 ref={heading} tabIndex={-1} className="font-semibold text-hm-ink">Resume readiness</h4>
        <Badge tone={checkoutNeedsConfirmation ? readiness.tone : result ? (result.status === "verified" ? "accent" : "amber") : readiness.tone}>
          {checkoutNeedsConfirmation ? readiness.label : status?.label ?? readiness.label}
        </Badge>
      </div>
      <p role={status && !checkoutNeedsConfirmation ? "status" : undefined}>{checkoutNeedsConfirmation ? readiness.note : status?.note ?? readiness.note}</p>
      {checkoutNeedsConfirmation && status && <p role="status">{status.label}. {status.note}</p>}
      {(result?.repository || result?.branch) && (
        <p>{[result.repository, result.branch].filter(Boolean).join(" · ")}</p>
      )}
      {claimNote && <p>{claimNote}</p>}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" aria-expanded={open} onClick={() => setOpen((current) => !current)}>
          Resume from checkpoint
        </Button>
        {git?.commit_sha && git.published_branch && (
          <Button variant="outline" size="sm" disabled={checking} onClick={() => void verify()}>
            {checking ? "Checking remote commit…" : "Verify remote commit"}
          </Button>
        )}
      </div>
      {open && (
        <div className="space-y-2">
          {checkpoints.length > 1 && (
            <select aria-label="Checkpoint to resume" value={selected.id} onChange={(event) => setCheckpointId(event.target.value)}
              className="min-h-8 w-full rounded-md border border-hm-border bg-hm-surface px-2">
              {checkpoints.map((checkpoint) => (
                <option key={checkpoint.id} value={checkpoint.id}>
                  {new Date(checkpoint.createdAt).toLocaleString()} · {checkpoint.agentId} · {describeReadiness(checkpoint.git).label}
                </option>
              ))}
            </select>
          )}
          <label className="flex items-start gap-2">
            <input className="mt-0.5" type="checkbox" checked={stopped} onChange={(event) => setStopped(event.target.checked)} />
            <span>The previous agent has stopped editing the task.</span>
          </label>
          <p className="select-text whitespace-pre-wrap break-words rounded-md bg-hm-subtle p-2 text-hm-ink">{instruction}</p>
          <CopyButton key={instruction} text={instruction} label="Copy resume instruction" />
        </div>
      )}
    </section>
  );
}
