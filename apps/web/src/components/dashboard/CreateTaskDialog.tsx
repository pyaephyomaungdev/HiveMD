import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { DropdownSelect } from "@/components/ui/dropdown-menu";
import { NativeDialog } from "@/components/ui/native-dialog";
import type { CreateTaskPayload, TaskComplexity } from "@/data/types";

/** Splits scope input on newlines/commas and rejects paths outside the repo. */
export function parseScopeInput(raw: string): { scope: string[]; error: string | null } {
  const scope: string[] = [];
  for (const entry of raw.split(/[\n,]/)) {
    const p = entry.trim().replace(/\\/g, "/").replace(/^\.\//, "");
    if (!p) continue;
    if (p.split("/").includes("..")) {
      return { scope: [], error: `Scope path must stay inside the repository: ${entry.trim()}` };
    }
    if (!scope.includes(p)) scope.push(p);
  }
  return { scope, error: null };
}

const COMPLEXITY_OPTIONS = [
  { value: "low" as const, label: "Low (Tier 1)" },
  { value: "medium" as const, label: "Medium (Tier 2)" },
  { value: "high" as const, label: "High (Tier 3)" },
];

export interface CreateTaskDialogProps {
  open: boolean;
  onClose: () => void;
  onCreate: (payload: CreateTaskPayload) => Promise<void>;
}

export function CreateTaskDialog({
  open,
  onClose,
  onCreate,
}: CreateTaskDialogProps) {
  const [title, setTitle] = useState("");
  const [objective, setObjective] = useState("");
  const [complexity, setComplexity] = useState<TaskComplexity>("low");
  const [cluster, setCluster] = useState("module-auth");
  const [dependsOn, setDependsOn] = useState("");
  const [scopeText, setScopeText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) {
      setError(null);
    }
  }, [open]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!title.trim() || !objective.trim()) {
      setError("Title and objective are required.");
      return;
    }
    const parsedScope = parseScopeInput(scopeText);
    if (parsedScope.error) {
      setError(parsedScope.error);
      return;
    }

    setSubmitting(true);
    try {
      await onCreate({
        title: title.trim(),
        objective: objective.trim(),
        complexity,
        cluster: cluster.trim() || null,
        dependsOn: dependsOn
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        relatedDocs: [],
        evidenceRequired: ["git_commit", "test_output"],
        ...(parsedScope.scope.length > 0 ? { scope: parsedScope.scope } : {}),
      });
      setTitle("");
      setObjective("");
      setDependsOn("");
      setScopeText("");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create task");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <NativeDialog
      open={open}
      onClose={onClose}
      title="Create Markdown Task"
      onSubmit={(e) => void handleSubmit(e)}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={submitting}>
            {submitting ? "Creating..." : "Create Task"}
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
            htmlFor="hm-task-title"
            className="block text-[12.5px] font-medium text-hm-ink"
          >
            Title
          </label>
          <input
            id="hm-task-title"
            type="text"
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Move login validation messages to i18n JSON"
            className="mt-1 w-full rounded-[6px] border border-hm-border bg-hm-surface px-3 py-2 text-[13px] text-hm-ink focus:border-hm-accent"
          />
        </div>

        <div>
          <label
            htmlFor="hm-task-objective"
            className="block text-[12.5px] font-medium text-hm-ink"
          >
            Objective
          </label>
          <textarea
            id="hm-task-objective"
            rows={3}
            value={objective}
            onChange={(e) => setObjective(e.target.value)}
            placeholder="Describe what needs to be implemented and verified..."
            className="mt-1 w-full rounded-[6px] border border-hm-border bg-hm-surface px-3 py-2 text-[13px] text-hm-ink focus:border-hm-accent"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="min-w-0">
            <span className="block text-[12.5px] font-medium text-hm-ink">
              Complexity Tier
            </span>
            <DropdownSelect
              value={complexity}
              onChange={setComplexity}
              options={COMPLEXITY_OPTIONS}
              ariaLabel="Complexity Tier"
              size="md"
              className="mt-1 w-full"
            />
          </div>

          <div>
            <label
              htmlFor="hm-task-cluster"
              className="block text-[12.5px] font-medium text-hm-ink"
            >
              Cluster
            </label>
            <input
              id="hm-task-cluster"
              type="text"
              value={cluster}
              onChange={(e) => setCluster(e.target.value)}
              placeholder="module-auth"
              className="mt-1 w-full rounded-[6px] border border-hm-border bg-hm-surface px-3 py-2 font-mono text-[12.5px] text-hm-ink"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="hm-task-deps"
            className="block text-[12.5px] font-medium text-hm-ink"
          >
            Depends On (comma-separated IDs)
          </label>
          <input
            id="hm-task-deps"
            type="text"
            value={dependsOn}
            onChange={(e) => setDependsOn(e.target.value)}
            placeholder="TASK-040, TASK-042"
            className="mt-1 w-full rounded-[6px] border border-hm-border bg-hm-surface px-3 py-2 font-mono text-[12.5px] text-hm-ink"
          />
        </div>

        <div>
          <label
            htmlFor="hm-task-scope"
            className="block text-[12.5px] font-medium text-hm-ink"
          >
            Scope (optional)
          </label>
          <textarea
            id="hm-task-scope"
            rows={2}
            value={scopeText}
            onChange={(e) => setScopeText(e.target.value)}
            placeholder={"apps/web/**\npackages/db/src/sqlite/adapter.ts"}
            aria-describedby="hm-task-scope-hint"
            className="mt-1 w-full rounded-[6px] border border-hm-border bg-hm-surface px-3 py-2 font-mono text-[12.5px] text-hm-ink focus:border-hm-accent"
          />
          <p id="hm-task-scope-hint" className="mt-1 text-[11.5px] text-hm-ink-muted">
            Files or folders this task will change, one per line. While it is
            claimed, no other agent can claim a task touching the same paths.
          </p>
        </div>
      </div>
    </NativeDialog>
  );
}
