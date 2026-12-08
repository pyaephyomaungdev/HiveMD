import { KeyRound, ShieldCheck } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { NativeDialog } from "@/components/ui/native-dialog";

export interface WorkspaceSignInDialogProps {
  open: boolean;
  dialect: string;
  authMode: string;
  onSignIn: (token: string) => Promise<void>;
  onContinueDemo: () => void;
}

export function WorkspaceSignInDialog({
  open,
  dialect,
  authMode,
  onSignIn,
  onContinueDemo,
}: WorkspaceSignInDialogProps) {
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!token.trim()) {
      setError("Please enter your workspace or admin token.");
      return;
    }

    setSubmitting(true);
    try {
      await onSignIn(token.trim());
      setToken("");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to sign into workspace"
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <NativeDialog
      open={open}
      onClose={onContinueDemo}
      title="Team Workspace Sign-In"
      onSubmit={handleSubmit}
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onContinueDemo}
          >
            Preview Demo Workspace
          </Button>
          <Button type="submit" size="sm" disabled={submitting}>
            {submitting ? "Verifying..." : "Unlock Workspace"}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 rounded-[8px] border border-hm-border bg-hm-subtle/60 p-3 text-[12.5px] text-hm-ink-muted">
          <ShieldCheck className="h-4 w-4 shrink-0 text-hm-accent" />
          <span className="min-w-0 flex-1">
            This HiveMD workspace is running in Team Mode. Your token is
            verified server-side and stored in an{" "}
            <code className="font-mono text-hm-ink">HttpOnly</code> session
            cookie.
          </span>
          <Badge tone="neutral" className="font-mono text-[11px]">
            {dialect} · {authMode}
          </Badge>
        </div>

        <div>
          <label
            htmlFor="hm-workspace-token"
            className="mb-1.5 flex items-center gap-1.5 text-[12.5px] font-medium text-hm-ink"
          >
            <KeyRound className="h-3.5 w-3.5 text-hm-accent" />
            Workspace / Admin Token
          </label>
          <input
            id="hm-workspace-token"
            type="password"
            autoComplete="off"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="hmd_admin_... / hmd_agent_... / hmd_view_..."
            className="h-9 w-full rounded-[6px] border border-hm-border bg-hm-canvas px-3 font-mono text-[12.5px] text-hm-ink placeholder:text-hm-ink-muted focus:border-hm-accent focus:outline-none"
          />
          <p className="mt-1.5 text-[11.5px] text-hm-ink-muted">
            Roles: <strong className="text-hm-ink">admin</strong> (full access +
            tokens), <strong className="text-hm-ink">agent</strong> (tasks &
            knowledge), <strong className="text-hm-ink">viewer</strong>{" "}
            (read-only).
          </p>
        </div>

        {error && (
          <div className="rounded-[6px] border border-hm-crimson-border bg-hm-crimson-tint px-3 py-2 text-[12px] text-hm-crimson-ink">
            {error}
          </div>
        )}
      </div>
    </NativeDialog>
  );
}
