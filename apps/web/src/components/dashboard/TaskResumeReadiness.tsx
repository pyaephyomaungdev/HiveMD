import { useEffect, useRef, useState } from "react";
import { CheckpointReference } from "./CheckpointReference";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { getTaskRecoveryState } from "@/data/task-recovery";
import type { RemoteCommitVerification, TaskCheckpoint, TaskItem, TaskPullRequest } from "@/data/types";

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
    label: "Remote verification needed", tone: "amber",
    note: "A shared branch was reported. Verify that it contains the checkpoint commit and that the next agent has access.",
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

export function TaskResumeReadiness({ task, checkpoints, scope = [], pullRequests = [], openRequest }: {
  task: TaskItem; checkpoints: TaskCheckpoint[]; scope?: string[]; pullRequests?: TaskPullRequest[]; openRequest?: number;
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
  const [checkError, setCheckError] = useState("");
  useEffect(() => () => checkController.current?.abort(), []);
  const selected = checkpoints.find((item) => item.id === checkpointId) ?? checkpoints[0];
  useEffect(() => {
    checkController.current?.abort();
    setRemoteCheck(undefined);
    setCheckError("");
    setStopped(false);
  }, [task.id, selected?.id]);
  if (!selected) return null;
  const { git } = selected;
  const readiness = describeReadiness(git);
  const checkoutNeedsConfirmation = git?.dirty !== false;
  const currentCheck = remoteCheck?.id === selected.id ? remoteCheck : undefined;
  const savedCheck = selected.remoteVerification;
  const result = !currentCheck ? savedCheck : !currentCheck.result ? undefined
    : savedCheck && currentCheck.result.checkedAt && Date.parse(savedCheck.checkedAt) > Date.parse(currentCheck.result.checkedAt) ? savedCheck : currentCheck.result;
  const status = result && REMOTE_RESULTS[result.status];
  const checking = Boolean(currentCheck && !result);
  const verify = async () => {
    checkController.current?.abort();
    const controller = new AbortController();
    checkController.current = controller;
    setRemoteCheck({ id: selected.id });
    setCheckError("");
    try {
      const response = await fetch(
        `/api/tasks/${encodeURIComponent(task.id)}/checkpoints/${encodeURIComponent(selected.id)}/remote`,
        { method: "POST", cache: "no-store", signal: controller.signal }
      );
      if (!response.ok) throw new Error(response.status === 403 ? "Agent access is required to save a verification." : "Could not verify and save the remote check. Try again.");
      const result = await response.json() as RemoteCommitVerification;
      if (!controller.signal.aborted) setRemoteCheck({ id: selected.id, result });
    } catch (error) {
      if (!controller.signal.aborted) {
        setRemoteCheck(undefined);
        setCheckError(error instanceof Error ? error.message : "Could not verify and save the remote check. Try again.");
      }
    }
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
    `Handoff package for ${task.id}: ${task.title}`,
    `Checkpoint ${selected.id} saved at ${selected.createdAt} by ${selected.agentId} (${selected.stage}).`,
    `Summary: ${selected.summary}`,
    `Task status at last load: ${task.status} (updated ${task.updatedAt}).`,
    scope.length ? `Task scope: ${scope.join(", ")}` : "No task scope recorded.",
    pullRequests.length ? `Linked pull requests: ${pullRequests.map((pr) => `${pr.url}${pr.snapshot ? ` — ${pr.snapshot.status}${pr.snapshot.checkedAt ? ` checked ${pr.snapshot.checkedAt}` : " (check time unavailable)"}${pr.snapshot.stale ? " (stale)" : ""}` : " — status not checked"}`).join("; ")}` : "No pull requests linked.",
    selected.context?.blocker ? `Blocker: ${selected.context.blocker}` : "No blocker recorded.",
    selected.context?.decisions?.length ? `Decisions: ${selected.context.decisions.join("; ")}` : "No decisions recorded.",
    selected.context?.references?.length ? `References: ${selected.context.references.join("; ")}` : "No references recorded.",
    git?.changed_files?.length ? `Files reported changed at checkpoint: ${git.changed_files.join(", ")}` : null,
    "Connect to the same HiveMD workspace and use the same project repository.",
    claimNote,
    status && result ? `Remote verification: ${status.label}. ${status.note}${result.checkedAt ? ` Checked at ${result.checkedAt}${result.checkedBy ? ` by ${result.checkedBy}` : ""}.` : " Check time unavailable."}` : `Remote verification: not checked. ${readiness.note}`,
    "Verification is a snapshot; recheck before editing because the branch and access can change.",
    result?.repository ? `GitHub repository: ${result.repository}` : null,
    status && checkoutNeedsConfirmation ? readiness.note : null,
    git?.branch ? `Checkpoint branch: ${git.branch}` : null,
    git?.published_branch ? `Shared branch reported by the agent: ${git.published_branch}` : null,
    git?.commit_sha ? `Checkpoint commit: ${git.commit_sha}` : null,
    git?.base_sha ? `Checkpoint base commit: ${git.base_sha}` : null,
    git?.published_branch && git.commit_sha
      ? "On another machine, fetch the shared branch and confirm it contains the checkpoint commit before resuming."
      : null,
    `Call HiveMD's resume_task with ${JSON.stringify(args)}.`,
    stopped ? null : "If HiveMD requires confirmation, verify the previous agent has stopped before retrying with previous_agent_stopped set to true.",
    "Verify the checkpoint commit and any required local changes before editing.",
    selected.next_step?.trim() ? `Saved next step: ${selected.next_step}` : "No next step was recorded. Ask the previous agent for the next action.",
    git?.observed_at ? `Checkout state observed at ${git.observed_at} (reported at ${selected.createdAt}).` : `Checkout state was reported at ${selected.createdAt}; its observation time was not recorded.`,
    selected.tests?.length ? `Reported tests: ${selected.tests.map((test) => `${test.command} (exit ${test.exit_code})${test.ran_at ? ` at ${test.ran_at}` : " — run time not recorded"}${test.summary ? ` — ${test.summary}` : ""}`).join("; ")}` : "No test results were recorded. Identify and run the relevant checks.",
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
      {checkError && <p role="alert">{checkError}</p>}
      {result?.checkedAt && <p>Remote checked <time dateTime={result.checkedAt}>{new Date(result.checkedAt).toLocaleString()}</time>{result.checkedBy && ` by ${result.checkedBy}`}. Recheck before editing; remote state can change.</p>}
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
            <select aria-label="Checkpoint to resume" value={selected.id} onChange={(event) => { checkController.current?.abort(); setCheckpointId(event.target.value); setStopped(false); setCheckError(""); }}
              className="min-h-8 w-full rounded-md border border-hm-border bg-hm-surface px-2">
              {checkpoints.map((checkpoint) => (
                <option key={checkpoint.id} value={checkpoint.id}>
                  {new Date(checkpoint.createdAt).toLocaleString()} · {checkpoint.agentId} · {describeReadiness(checkpoint.git).label}
                </option>
              ))}
            </select>
          )}
          <div aria-label="Resume preflight" className="space-y-2 rounded-md border border-hm-border p-3">
            <h5 className="font-semibold text-hm-ink">Resume preflight</h5>
            <h5 className="font-semibold text-hm-ink">Handoff package</h5>
            <p>Checkpoint saved <time dateTime={selected.createdAt}>{new Date(selected.createdAt).toLocaleString()}</time> by {selected.agentId} · {selected.stage}</p>
            <div><strong className="text-hm-ink">Summary</strong><p>{selected.summary}</p></div>
            <div><strong className="text-hm-ink">Task scope</strong><p className="break-words">{scope.length ? scope.join(", ") : "No task scope recorded."}</p></div>
            <div><strong className="text-hm-ink">Linked pull requests</strong>{pullRequests.length ? <ul className="space-y-1">{pullRequests.map((pr) => <li key={pr.id} className="break-words"><a href={pr.url} target="_blank" rel="noreferrer" className="text-hm-accent underline">{pr.url}</a>{pr.snapshot ? <> · {pr.snapshot.status}{pr.snapshot.checkedAt ? <> · checked <time dateTime={pr.snapshot.checkedAt}>{new Date(pr.snapshot.checkedAt).toLocaleString()}</time></> : " · check time unavailable"}{pr.snapshot.stale && " · stale"}</> : " · status not checked"}</li>)}</ul> : <p>No pull requests linked.</p>}</div>
            <div><strong className="text-hm-ink">Blocker</strong><p>{selected.context?.blocker || "No blocker recorded."}</p></div>
            <div><strong className="text-hm-ink">Decisions</strong>{selected.context?.decisions?.length ? <ul className="list-disc pl-4">{selected.context.decisions.map((decision, index) => <li key={index}>{decision}</li>)}</ul> : <p>No decisions recorded.</p>}</div>
            <div><strong className="text-hm-ink">References</strong>{selected.context?.references?.length ? <ul className="list-disc pl-4">{selected.context.references.map((reference, index) => <li key={index} className="break-words"><CheckpointReference reference={reference} /></li>)}</ul> : <p>No references recorded.</p>}</div>
            {git?.changed_files?.length ? <div><strong className="text-hm-ink">Files reported changed</strong><ul className="list-disc pl-4">{git.changed_files.map((file, index) => <li key={index} className="break-all">{file}</li>)}</ul></div> : null}
            <p>{git?.observed_at ? <>Checkout observed <time dateTime={git.observed_at}>{new Date(git.observed_at).toLocaleString()}</time>.</> : "Checkout observation time was not recorded; state is from the checkpoint report."} Test run times are agent-reported when provided.</p>
            <div><strong className="text-hm-ink">Remote commit and access</strong><p>{checking ? "Checking GitHub…" : status ? `${status.label}. ${status.note}` : git?.commit_sha && git.published_branch ? "Not checked yet. Select Verify remote commit to check the shared branch and repository access." : "Checkpoint commit or shared branch is missing. Ask the previous agent to publish the commit and save another checkpoint."}</p></div>
            {git?.published_branch && <p>Shared branch <code className="text-hm-ink">{git.published_branch}</code></p>}
            {git?.commit_sha && <p className="break-all">Checkpoint commit <code className="text-hm-ink">{git.commit_sha}</code></p>}
            {result?.repository && <p>GitHub repository <code className="text-hm-ink">{result.repository}</code></p>}
            <div><strong className="text-hm-ink">Uncommitted changes</strong><p>{git?.dirty === true ? "The agent reported uncommitted changes. Recover them from the original checkout before resuming." : git?.dirty === false ? "The agent reported a clean checkout at the checkpoint. Confirm the current checkout before editing." : "Checkout state was not recorded. Ask the previous agent to confirm whether local changes need recovery."}</p></div>
            <div><strong className="text-hm-ink">Next step</strong><p>{selected.next_step?.trim() || "No next step was recorded. Ask the previous agent for the next action."}</p></div>
            <div><strong className="text-hm-ink">Reported test results</strong>{selected.tests?.length ? <ul className="list-disc pl-4">{selected.tests.map((test, index) => <li key={index}><code>{test.command}</code> · exit {test.exit_code}{test.summary ? ` · ${test.summary}` : ""}{test.ran_at ? <> · ran <time dateTime={test.ran_at}>{new Date(test.ran_at).toLocaleString()}</time></> : " · run time not recorded"}{test.exit_code !== 0 && " · Investigate and rerun this test."}</li>)}</ul> : <p>No test results recorded. Identify and run the relevant checks.</p>}</div>
          </div>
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
