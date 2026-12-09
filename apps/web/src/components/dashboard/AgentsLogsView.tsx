import { Activity, Unlock } from "lucide-react";
import { useState } from "react";
import { AgentLogoSvg, resolveAgentBrand } from "@/components/ui/agent-logos";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { AgentLogItem, TaskItem } from "@/data/types";

const KNOWN_AGENTS = [
  "antigravity",
  "claude-code",
  "cursor-grok",
  "zcode",
  "codex",
  "gemini-cli",
  "opencode",
];

export interface AgentsLogsViewProps {
  tasks: TaskItem[];
  logs: AgentLogItem[];
  onReleaseLock: (taskId: string) => Promise<void>;
}

export function AgentsLogsView({
  tasks,
  logs,
  onReleaseLock,
}: AgentsLogsViewProps) {
  const [agentFilter, setAgentFilter] = useState<string>("all");

  const activeLeases = tasks.filter(
    (t) =>
      t.assignee &&
      (t.status === "claimed" || t.status === "in_progress" || t.status === "review")
  );

  const extraAgents = Array.from(
    new Set(
      logs
        .map((l) => l.agentId)
        .filter(
          (id) =>
            Boolean(id) &&
            id !== "system" &&
            !KNOWN_AGENTS.some((k) => id === k || id.startsWith(`${k}-`))
        )
    )
  );
  const filterOptions = ["all", ...KNOWN_AGENTS, ...extraAgents, "system"];

  const matchesAgentFilter = (agentId: string, filter: string): boolean => {
    if (filter === "all") return true;
    return agentId === filter || (filter !== "system" && agentId.startsWith(`${filter}-`));
  };

  const filteredLogs = logs.filter((l) => matchesAgentFilter(l.agentId, agentFilter));

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 overflow-hidden">
      {/* Agent Status Strip */}
      <div className="grid shrink-0 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {KNOWN_AGENTS.map((agent) => {
          const activeTask = activeLeases.find(
            (t) => t.assignee && matchesAgentFilter(t.assignee, agent)
          );
          return (
            <div
              key={agent}
              className="min-w-0 overflow-hidden rounded-[10px] border border-hm-border bg-hm-surface p-3.5"
            >
              <div className="flex items-center justify-between gap-2 min-w-0">
                <span className="flex min-w-0 items-center gap-2">
                  <AgentLogoSvg
                    brand={resolveAgentBrand(agent)}
                    className="h-4 w-4 shrink-0"
                  />
                  <span className="min-w-0 truncate font-mono text-[12.5px] font-semibold text-hm-ink">
                    {agent}
                  </span>
                </span>
                <Badge tone={activeTask ? "amber" : "neutral"} className="shrink-0">
                  {activeTask ? "Active" : "Idle"}
                </Badge>
              </div>
              {activeTask ? (
                <div className="mt-2.5 space-y-2 min-w-0">
                  <p className="break-words text-[12.5px] text-hm-ink">
                    <span className="font-mono font-semibold">{activeTask.id}</span>{" "}
                    — {activeTask.title}
                  </p>
                  <div className="flex min-w-0 items-center justify-between gap-2">
                    <span
                      className="min-w-0 flex-1 truncate font-mono text-[11px] text-hm-ink-muted"
                      title={activeTask.resolvedModel ?? "auto"}
                    >
                      {activeTask.resolvedModel ?? "auto"}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      className="shrink-0"
                      onClick={() => void onReleaseLock(activeTask.id)}
                    >
                      <Unlock className="h-3 w-3" />
                      Release
                    </Button>
                  </div>
                </div>
              ) : (
                <p className="mt-2.5 text-[12px] text-hm-ink-muted">
                  Ready for `/next-hivemd` task claim.
                </p>
              )}
            </div>
          );
        })}
      </div>

      {/* Audit Log Table */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[10px] border border-hm-border bg-hm-surface">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-hm-border bg-hm-subtle/60 px-4 py-2.5">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-hm-ink">
            <Activity className="h-4 w-4 text-hm-accent" />
            <span>Execution Audit Log</span>
          </div>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter audit logs by agent">
            {filterOptions.map((id) => {
              const active = agentFilter === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setAgentFilter(id)}
                  className={`inline-flex h-7 items-center rounded-[6px] border px-2.5 font-mono text-[11.5px] font-medium transition-colors cursor-pointer ${
                    active
                      ? "border-hm-accent bg-hm-accent text-white"
                      : "border-hm-border bg-hm-surface text-hm-ink-muted hover:border-hm-border-strong hover:text-hm-ink"
                  }`}
                >
                  {id}
                </button>
              );
            })}
          </div>
        </div>

        <ScrollArea orientation="both" className="min-h-0 flex-1">
          <table className="w-full border-collapse text-left text-[12.5px]">
            <thead className="sticky top-0 z-10">
              <tr className="border-b border-hm-border bg-hm-canvas text-[11.5px] font-semibold text-hm-ink-muted uppercase">
                <th className="px-4 py-2.5">Time</th>
                <th className="px-4 py-2.5">Agent</th>
                <th className="px-4 py-2.5">Task</th>
                <th className="px-4 py-2.5">Action</th>
                <th className="px-4 py-2.5">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hm-border">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="px-4 py-8 text-center text-hm-ink-muted"
                  >
                    No audit log entries match this filter.
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-hm-canvas/70">
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11.5px] text-hm-ink-muted tabular-nums">
                      {new Date(log.createdAt).toLocaleTimeString()}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-hm-ink">
                      {log.agentId}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-hm-cobalt">
                      {log.taskId ?? "—"}
                    </td>
                    <td className="px-4 py-2.5">
                      <Badge
                        tone={
                          log.action.includes("completed") ||
                          log.action.includes("unlocked")
                            ? "accent"
                            : log.action.includes("expired")
                              ? "crimson"
                              : "neutral"
                        }
                      >
                        {log.action}
                      </Badge>
                    </td>
                    <td className="max-w-[340px] truncate px-4 py-2.5 font-mono text-[11.5px] text-hm-ink-muted">
                      {JSON.stringify(log.payload)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </ScrollArea>
      </div>
    </div>
  );
}
