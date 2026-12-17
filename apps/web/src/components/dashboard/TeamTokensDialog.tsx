import { Check, Copy, KeyRound, LogOut, PlugZap, Plus, Trash2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { AgentLogoSvg, type AgentBrandId } from "@/components/ui/agent-logos";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownSelect } from "@/components/ui/dropdown-menu";
import { NativeDialog } from "@/components/ui/native-dialog";
import type {
  AuthSessionInfo,
  WorkspaceRole,
  WorkspaceTokenItem,
} from "@/data/types";

const ROLE_OPTIONS = [
  { value: "agent" as const, label: "Agent (MCP + Tasks + Knowledge)" },
  { value: "viewer" as const, label: "Viewer (Read-Only)" },
  { value: "admin" as const, label: "Admin (Full + Token Management)" },
];

export interface TeamTokensDialogProps {
  open: boolean;
  onClose: () => void;
  mode: "live" | "demo";
  dialect: string;
  authSession: AuthSessionInfo | null;
  onListTokens: () => Promise<WorkspaceTokenItem[]>;
  onCreateToken: (input: {
    name: string;
    role: WorkspaceRole;
    expiresInDays?: number | null;
  }) => Promise<{ token: WorkspaceTokenItem; rawToken: string }>;
  onRevokeToken: (id: string) => Promise<void>;
  onSignOut: () => Promise<void>;
}

export function TeamTokensDialog({
  open,
  onClose,
  mode,
  dialect,
  authSession,
  onListTokens,
  onCreateToken,
  onRevokeToken,
  onSignOut,
}: TeamTokensDialogProps) {
  const isTeamMode =
    mode === "live" && authSession && authSession.authMode !== "local";
  const isAdmin = isTeamMode && authSession?.role === "admin";

  const [tokens, setTokens] = useState<WorkspaceTokenItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [name, setName] = useState("");
  const [role, setRole] = useState<WorkspaceRole>("agent");
  const [creating, setCreating] = useState(false);
  const [newRawToken, setNewRawToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [detectedIdes, setDetectedIdes] = useState<
    Array<{
      id: AgentBrandId;
      label: string;
      scope: string;
      configPath: string;
      detected: boolean;
      connected: boolean;
    }>
  >([]);
  const [connectingIdes, setConnectingIdes] = useState(false);
  const [connectNotice, setConnectNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setNewRawToken(null);
      setError(null);
      setConnectNotice(null);
      return;
    }
    if (isTeamMode || mode !== "live") return;
    void fetch("/api/mcp/ides", { credentials: "same-origin" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { ides?: typeof detectedIdes } | null) => {
        if (json?.ides) {
          setDetectedIdes(json.ides.filter((item) => item.scope === "global"));
        }
      })
      .catch(() => undefined);
  }, [isTeamMode, mode, open]);

  const handleAutoConnectIdes = async () => {
    setConnectingIdes(true);
    setConnectNotice(null);
    try {
      const res = await fetch("/api/mcp/connect", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transport: "stdio", scope: "global" }),
      });
      if (!res.ok) {
        throw new Error("Auto-connect is only available in local mode.");
      }
      const json = (await res.json()) as {
        results: Array<{ label: string; action: string }>;
      };
      const connectedNames = json.results
        .filter((r) => r.action === "connected")
        .map((r) => r.label);
      setConnectNotice(
        connectedNames.length > 0
          ? `Connected: ${connectedNames.join(", ")} (.bak backup saved)`
          : "No installed IDE config folders detected."
      );
      const refreshRes = await fetch("/api/mcp/ides", {
        credentials: "same-origin",
      });
      if (refreshRes.ok) {
        const refreshed = (await refreshRes.json()) as {
          ides?: typeof detectedIdes;
        };
        if (refreshed.ides) {
          setDetectedIdes(
            refreshed.ides.filter((item) => item.scope === "global")
          );
        }
      }
    } catch (err) {
      setConnectNotice(
        err instanceof Error ? err.message : "Failed to connect IDEs"
      );
    } finally {
      setConnectingIdes(false);
    }
  };

  useEffect(() => {
    if (!open || !isAdmin) return;
    setLoading(true);
    setError(null);
    void onListTokens()
      .then((list) => setTokens(list))
      .catch((err) =>
        setError(
          err instanceof Error ? err.message : "Failed to load workspace tokens"
        )
      )
      .finally(() => setLoading(false));
  }, [isAdmin, onListTokens, open]);

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard blocked in non-HTTPS test contexts
    }
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const created = await onCreateToken({ name: name.trim(), role });
      setTokens((prev) => [created.token, ...prev]);
      setNewRawToken(created.rawToken);
      setName("");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to create workspace token"
      );
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (id: string) => {
    setError(null);
    try {
      await onRevokeToken(id);
      setTokens((prev) =>
        prev.map((t) =>
          t.id === id ? { ...t, revokedAt: new Date().toISOString() } : t
        )
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to revoke token");
    }
  };

  const originUrl =
    typeof window !== "undefined" ? window.location.origin : "https://your-hivemd.workers.dev";

  const personalMcpSnippet = JSON.stringify(
    {
      mcpServers: {
        hivemd: {
          command: "npx",
          args: ["-y", "hivemd", "--vault", "/path/to/your-vault"],
        },
      },
    },
    null,
    2
  );

  const remoteMcpSnippet = JSON.stringify(
    {
      mcpServers: {
        hivemd: {
          url: `${originUrl}/api/mcp`,
          headers: {
            Authorization: `Bearer ${newRawToken ?? "<YOUR_HMD_AGENT_TOKEN>"}`,
          },
        },
      },
    },
    null,
    2
  );

  return (
    <NativeDialog
      open={open}
      onClose={onClose}
      title={isTeamMode ? "Team MCP & API Keys" : "Personal MCP Quick Connect"}
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          {isTeamMode ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                void onSignOut().then(() => onClose());
              }}
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </Button>
          ) : (
            <span className="text-[12px] text-hm-ink-muted">
              Zero cloud required · Local SQLite WAL
            </span>
          )}
          <Button type="button" size="sm" onClick={onClose}>
            Done
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {!isTeamMode ? (
          <>
            <div className="rounded-[8px] border border-hm-border bg-hm-subtle/60 p-3 text-[13px] text-hm-ink-muted">
              You are running in <strong className="text-hm-ink">Personal Mode</strong>{" "}
              (offline SQLite WAL, zero login or cloud keys needed). Paste this
              into Antigravity, Claude Code (<code className="font-mono">.mcp.json</code>),
              Cursor, Gemini CLI, or ZCode. Codex and OpenCode use their own
              config formats, so connect them with{" "}
              <code className="font-mono">hivemd connect</code>:
            </div>

            {mode === "live" && detectedIdes.length > 0 && (
              <div className="space-y-2.5 rounded-[8px] border border-hm-border bg-hm-surface p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold text-hm-ink">
                    Detected IDEs on This Machine
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    disabled={connectingIdes}
                    onClick={() => void handleAutoConnectIdes()}
                  >
                    <PlugZap className="h-3.5 w-3.5" />
                    {connectingIdes
                      ? "Connecting..."
                      : "1-Click Connect Detected IDEs"}
                  </Button>
                </div>
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {detectedIdes.map((ide) => (
                    <div
                      key={ide.configPath}
                      className="flex items-center justify-between gap-2 rounded-[6px] border border-hm-border bg-hm-canvas px-2.5 py-1.5 text-[12px]"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <AgentLogoSvg
                          brand={ide.id}
                          className="h-4 w-4 shrink-0"
                        />
                        <span className="truncate font-medium text-hm-ink">
                          {ide.label}
                        </span>
                      </div>
                      <Badge
                        tone={
                          ide.connected
                            ? "accent"
                            : ide.detected
                              ? "amber"
                              : "neutral"
                        }
                        className="shrink-0 text-[11px]"
                      >
                        {ide.connected
                          ? "Connected"
                          : ide.detected
                            ? "Detected"
                            : "Not found"}
                      </Badge>
                    </div>
                  ))}
                </div>
                {connectNotice && (
                  <p className="text-[12px] text-hm-ink-muted">
                    {connectNotice}
                  </p>
                )}
              </div>
            )}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-medium text-hm-ink">
                  Local Stdio MCP Config
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => void handleCopy("personal-mcp", personalMcpSnippet)}
                >
                  {copiedKey === "personal-mcp" ? (
                    <Check className="h-3.5 w-3.5 text-hm-accent" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copiedKey === "personal-mcp" ? "Copied" : "Copy JSON"}
                </Button>
              </div>
              <pre className="rounded-[6px] border border-hm-border bg-hm-canvas p-3 font-mono text-[12px] text-hm-ink whitespace-pre-wrap break-all">
                {personalMcpSnippet}
              </pre>
            </div>
            <div className="rounded-[8px] border border-hm-border bg-hm-surface p-3 text-[12px] text-hm-ink-muted">
              Want to collaborate with teammates on Cloudflare Free Tier (Workers + D1)? Run{" "}
              <code className="font-mono text-hm-ink">pnpm run setup:cloudflare</code>{" "}
              when you are ready to enable Team Mode.
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-hm-border bg-hm-subtle/60 p-3">
              <div className="flex items-center gap-2 text-[13px]">
                <KeyRound className="h-4 w-4 text-hm-accent" />
                <span className="font-medium text-hm-ink">
                  {authSession?.subject ?? "Authenticated"}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <Badge tone="accent" className="font-mono text-[11px]">
                  role: {authSession?.role ?? "agent"}
                </Badge>
                <Badge tone="neutral" className="font-mono text-[11px]">
                  {dialect}
                </Badge>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-medium text-hm-ink">
                  Remote Streamable HTTP MCP Config
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => void handleCopy("remote-mcp", remoteMcpSnippet)}
                >
                  {copiedKey === "remote-mcp" ? (
                    <Check className="h-3.5 w-3.5 text-hm-accent" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copiedKey === "remote-mcp" ? "Copied" : "Copy JSON"}
                </Button>
              </div>
              <pre className="rounded-[6px] border border-hm-border bg-hm-canvas p-3 font-mono text-[12px] text-hm-ink whitespace-pre-wrap break-all">
                {remoteMcpSnippet}
              </pre>
            </div>

            {isAdmin && (
              <div className="space-y-3 border-t border-hm-border pt-3">
                <h3 className="text-[13px] font-semibold text-hm-ink">
                  Mint Scoped Workspace Token
                </h3>
                <form
                  onSubmit={handleCreate}
                  className="flex flex-wrap items-center gap-2"
                >
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Token label (e.g. cursor-ci-agent)"
                    className="h-8 min-w-[160px] flex-1 rounded-[6px] border border-hm-border bg-hm-canvas px-2.5 text-[13px] text-hm-ink placeholder:text-hm-ink-muted focus:border-hm-accent focus:outline-none"
                  />
                  <div className="w-[210px]">
                    <DropdownSelect
                      ariaLabel="Token role"
                      value={role}
                      onChange={(val) => setRole(val as WorkspaceRole)}
                      options={ROLE_OPTIONS}
                    />
                  </div>
                  <Button type="submit" size="sm" disabled={creating || !name.trim()}>
                    <Plus className="h-3.5 w-3.5" />
                    {creating ? "Minting..." : "Create"}
                  </Button>
                </form>

                {newRawToken && (
                  <div className="space-y-1.5 rounded-[8px] border border-hm-accent/40 bg-hm-accent/10 p-3">
                    <div className="flex items-center justify-between gap-2 text-[12px] font-medium text-hm-ink">
                      <span>Copy this token now (shown once):</span>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => void handleCopy("new-token", newRawToken)}
                      >
                        {copiedKey === "new-token" ? (
                          <Check className="h-3.5 w-3.5 text-hm-accent" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        {copiedKey === "new-token" ? "Copied" : "Copy"}
                      </Button>
                    </div>
                    <code className="block break-all font-mono text-[12px] text-hm-ink">
                      {newRawToken}
                    </code>
                  </div>
                )}

                {error && (
                  <div className="rounded-[6px] border border-hm-crimson-border bg-hm-crimson-tint px-3 py-2 text-[12px] text-hm-crimson-ink">
                    {error}
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="text-[12px] font-medium text-hm-ink">
                    Active & Revoked Tokens
                  </div>
                  {loading ? (
                    <div className="text-[12px] text-hm-ink-muted">
                      Loading tokens...
                    </div>
                  ) : tokens.length === 0 ? (
                    <div className="rounded-[6px] border border-dashed border-hm-border p-3 text-[12px] text-hm-ink-muted">
                      No scoped tokens minted yet. You are currently signed in
                      with the root admin token.
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {tokens.map((item) => (
                        <div
                          key={item.id}
                          className="flex items-center justify-between gap-2 rounded-[6px] border border-hm-border bg-hm-surface px-3 py-2 text-[12px]"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="truncate font-medium text-hm-ink">
                                {item.name}
                              </span>
                              <Badge tone="neutral" className="font-mono text-[11px]">
                                {item.role}
                              </Badge>
                              {item.revokedAt && (
                                <Badge tone="crimson" className="text-[11px]">
                                  revoked
                                </Badge>
                              )}
                            </div>
                            <div className="font-mono text-[11px] text-hm-ink-muted">
                              {item.tokenPrefix}…
                            </div>
                          </div>
                          {!item.revokedAt && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() => void handleRevoke(item.id)}
                              aria-label={`Revoke ${item.name}`}
                            >
                              <Trash2 className="h-3.5 w-3.5 text-hm-crimson-ink" />
                            </Button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </NativeDialog>
  );
}
