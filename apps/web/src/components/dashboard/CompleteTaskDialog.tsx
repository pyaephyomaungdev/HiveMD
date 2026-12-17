import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { NativeDialog } from "@/components/ui/native-dialog";
import type { CompleteTaskPayload, TaskItem } from "@/data/types";

export interface CompleteTaskDialogProps {
  task: TaskItem | null;
  onClose: () => void;
  onComplete: (taskId: string, payload: CompleteTaskPayload) => Promise<void>;
}

export function CompleteTaskDialog({
  task,
  onClose,
  onComplete,
}: CompleteTaskDialogProps) {
  const [commitSha, setCommitSha] = useState("");
  const [command, setCommand] = useState("pnpm test");
  const [summary, setSummary] = useState("");
  const [passedCount, setPassedCount] = useState("1");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const taskId = task?.id ?? null;
  useEffect(() => {
    setError(null);
  }, [taskId]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!task) return;
    setError(null);
    setSubmitting(true);

    try {
      const countNum = Number.parseInt(passedCount, 10);
      await onComplete(task.id, {
        agentId: task.assignee ?? "dashboard",
        evidence: {
          git_commit: { commitSha: commitSha.trim() },
          test_output: {
            command: command.trim(),
            exitCode: 0,
            summary: summary.trim(),
            ...(Number.isFinite(countNum) && countNum > 0
              ? { passedCount: countNum }
              : {}),
          },
        },
      });
      setCommitSha("");
      setSummary("");
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Evidence Gate rejected completion"
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <NativeDialog
      open={Boolean(task)}
      onClose={onClose}
      title={task ? `Evidence Gate — ${task.id}` : "Complete Task"}
      onSubmit={(e) => void handleSubmit(e)}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={submitting}>
            {submitting ? "Verifying..." : "Verify & Mark Done"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && (
          <div className="rounded-[6px] border border-hm-crimson-border bg-hm-crimson-tint px-3 py-2 text-[12.5px] text-hm-crimson-ink">
            {error}
          </div>
        )}

        <div>
          <label
            htmlFor="hm-ev-sha"
            className="block text-[12.5px] font-medium text-hm-ink"
          >
            Git Commit SHA
          </label>
          <input
            id="hm-ev-sha"
            type="text"
            autoFocus
            value={commitSha}
            onChange={(e) => setCommitSha(e.target.value)}
            placeholder="a1b2c3d"
            className="mt-1 w-full rounded-[6px] border border-hm-border bg-hm-surface px-3 py-2 font-mono text-[12.5px] text-hm-ink"
          />
        </div>

        <div className="grid grid-cols-[1.4fr_0.6fr] gap-3">
          <div>
            <label
              htmlFor="hm-ev-cmd"
              className="block text-[12.5px] font-medium text-hm-ink"
            >
              Test Command
            </label>
            <input
              id="hm-ev-cmd"
              type="text"
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              className="mt-1 w-full rounded-[6px] border border-hm-border bg-hm-surface px-3 py-2 font-mono text-[12.5px] text-hm-ink"
            />
          </div>
          <div>
            <label
              htmlFor="hm-ev-passed"
              className="block text-[12.5px] font-medium text-hm-ink"
            >
              Passed
            </label>
            <input
              id="hm-ev-passed"
              type="number"
              min="1"
              value={passedCount}
              onChange={(e) => setPassedCount(e.target.value)}
              className="mt-1 w-full rounded-[6px] border border-hm-border bg-hm-surface px-3 py-2 font-mono text-[12.5px] text-hm-ink tabular-nums"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="hm-ev-summary"
            className="block text-[12.5px] font-medium text-hm-ink"
          >
            Test Summary
          </label>
          <input
            id="hm-ev-summary"
            type="text"
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="16 passed (16)"
            className="mt-1 w-full rounded-[6px] border border-hm-border bg-hm-surface px-3 py-2 font-mono text-[12.5px] text-hm-ink"
          />
        </div>
      </div>
    </NativeDialog>
  );
}
