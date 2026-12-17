import { ArrowRight, Check, ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";

type PreviewTask = {
  id: string;
  title: string;
  meta: ReactNode;
  tone?: "done";
};

const PREVIEW_COLUMNS: Array<{ name: string; count: number; tasks: PreviewTask[]; hideOnMobile?: boolean }> = [
  {
    name: "Ready",
    count: 1,
    hideOnMobile: true,
    tasks: [
      {
        id: "TASK-043",
        title: "Add E2E locale switch test for login validation",
        meta: <span>Unlocked by TASK-042</span>,
      },
    ],
  },
  {
    name: "Claimed",
    count: 1,
    hideOnMobile: true,
    tasks: [
      {
        id: "TASK-044",
        title: "Harden Clerk JWT session refresh edge cases",
        meta: (
          <span className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-hm-amber" aria-hidden="true" />
              claude-code
            </span>
            <span className="tabular-nums">24:13</span>
          </span>
        ),
      },
    ],
  },
  {
    name: "Done",
    count: 2,
    tasks: [
      {
        id: "TASK-042",
        title: "Move login validation messages to i18n JSON",
        meta: (
          <span className="flex items-center gap-1.5 text-hm-accent">
            <ShieldCheck className="h-3.5 w-3.5" />
            Evidence verified
          </span>
        ),
        tone: "done",
      },
    ],
  },
];

const EVIDENCE_ROWS: Array<{ check: string; value: string; note: string }> = [
  { check: "git commit", value: "a1b2c3d", note: "3 files, all inside scope" },
  { check: "pnpm test", value: "16 passed (16)", note: "exit 0" },
];

/**
 * Hero product view: the board with one task's verified evidence. Built in
 * code from the same sample tasks the dashboard demo uses.
 */
export function HeroBoardPreview() {
  return (
    <figure
      aria-label="HiveMD task board with verified evidence for TASK-042"
      className="overflow-hidden rounded-[14px] border border-hm-border bg-hm-surface shadow-[0_8px_24px_rgba(23,22,20,0.06)]"
    >
      <div className="flex h-11 items-center justify-between border-b border-hm-border px-4">
        <span className="text-[13px] font-medium text-hm-ink">Task Board</span>
        <span className="font-mono text-[12px] text-hm-ink-muted">vault/tasks</span>
      </div>

      <div className="grid gap-3 bg-hm-canvas p-3 sm:grid-cols-3">
        {PREVIEW_COLUMNS.map((column) => (
          <div
            key={column.name}
            className={`min-w-0 space-y-2 ${column.hideOnMobile ? "hidden sm:block" : ""}`}
          >
            <div className="flex items-center justify-between px-1 text-[12px] text-hm-ink-muted">
              <span className="font-medium">{column.name}</span>
              <span className="font-mono tabular-nums">{column.count}</span>
            </div>
            {column.tasks.map((task) => (
              <div
                key={task.id}
                className={`rounded-[8px] border bg-hm-surface p-3 ${
                  task.tone === "done" ? "border-hm-accent-border" : "border-hm-border"
                }`}
              >
                <div className="font-mono text-[11px] text-hm-ink-muted">{task.id}</div>
                <p className="mt-1 text-[13px] leading-[1.4] text-hm-ink">{task.title}</p>
                <div className="mt-3 text-[11px] text-hm-ink-muted font-mono">{task.meta}</div>
              </div>
            ))}
          </div>
        ))}
      </div>

      <div className="border-t border-hm-border px-4 py-4">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-[13px] font-medium text-hm-ink">Evidence</span>
          <span className="font-mono text-[12px] text-hm-ink-muted">complete_task · TASK-042</span>
        </div>
        <dl className="mt-3 divide-y divide-hm-border rounded-[8px] border border-hm-border">
          {EVIDENCE_ROWS.map((row) => (
            <div
              key={row.check}
              className="grid grid-cols-[16px_96px_1fr] items-center gap-3 px-3 py-2.5 font-mono text-[12px] sm:grid-cols-[16px_104px_1fr_auto]"
            >
              <Check className="h-4 w-4 text-hm-accent" aria-hidden="true" />
              <dt className="text-hm-ink-muted">{row.check}</dt>
              <dd className="truncate text-hm-ink tabular-nums">{row.value}</dd>
              <dd className="hidden text-hm-ink-muted sm:block">{row.note}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 flex items-center gap-2 font-mono text-[12px] text-hm-ink-muted">
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          status done, TASK-043 moved to Ready
        </p>
      </div>
    </figure>
  );
}

/** Asymmetric 2-column hairline specification ledger (replaces 3-col card grid). */
