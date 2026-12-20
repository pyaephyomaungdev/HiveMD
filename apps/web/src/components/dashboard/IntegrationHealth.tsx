import { useState } from "react";

interface Health {
  platform: "cloudflare";
  repository: { configured: boolean; access: "ok" | "error" | "not_checked" };
  webhook: { configured: boolean; lastReceivedAt: string | null };
  recovery: { configured: boolean; lastStatus: number | null; lastCheckedAt: string | null };
  push: { configured: boolean };
  checkedAt: string;
}

function time(value: string | null) {
  return value ? new Date(value).toLocaleString() : "None yet";
}

export function IntegrationHealth({ live }: { live: boolean }) {
  const [health, setHealth] = useState<Health | null>(null);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [testMessage, setTestMessage] = useState("");

  const refresh = async () => {
    setLoading(true);
    setMessage("");
    try {
      const response = await fetch("/api/integrations/health", { credentials: "same-origin" });
      if (response.status === 404) throw new Error("Integration health is available for Cloudflare workspaces. Local webhook and background push are not supported yet.");
      if (response.status === 403) throw new Error("Sign in as a workspace administrator to view integration health.");
      if (!response.ok) throw new Error("Could not check integration health. Check your workspace connection and try again.");
      setHealth(await response.json() as Health);
    } catch (error) {
      setHealth(null);
      setMessage(error instanceof Error ? error.message : "Could not check integration health.");
    } finally { setLoading(false); }
  };

  const testBrowserNotification = async () => {
    try {
      if (typeof Notification === "undefined") throw new Error("This browser does not support notifications.");
      const permission = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
      if (permission !== "granted") throw new Error("Allow notifications in your browser settings.");
      new Notification("HiveMD test notification", { body: "Browser notifications are working while this page is open." });
      setTestMessage("Browser notification sent. This does not test background push delivery.");
    } catch (error) { setTestMessage(error instanceof Error ? error.message : "Could not show a browser notification."); }
  };

  return <details className="mt-3 border-t border-hm-border pt-2" onToggle={(event) => { if (event.target === event.currentTarget && event.currentTarget.open && live && !health && !loading) void refresh(); }}>
    <summary className="cursor-pointer font-medium">Integration health & setup</summary>
    <div className="mt-2 space-y-2">
      {!live && <p>Connect to a workspace to check integrations.</p>}
      {loading && <p role="status">Checking integrations…</p>}
      {message && <p role="status">{message}</p>}
      {health && <>
        <p><strong>GitHub repository:</strong> {!health.repository.configured ? "Needs setup" : health.repository.access === "ok" ? "Accessible" : health.repository.access === "error" ? "Access check failed" : "Not checked"}</p>
        <p><strong>GitHub webhook:</strong> {health.webhook.configured ? "Configured" : "Needs setup"}. Last received: {time(health.webhook.lastReceivedAt)}.</p>
        <p><strong>Webhook recovery:</strong> {!health.recovery.configured ? "Needs setup" : health.recovery.lastStatus !== null && (health.recovery.lastStatus < 200 || health.recovery.lastStatus >= 300) ? "Error" : "Configured"}. Last checked: {time(health.recovery.lastCheckedAt)}.</p>
        <p><strong>Background push:</strong> {health.push.configured ? "Configured" : "Needs setup"}. Enable it separately on each device.</p>
        <p className="text-hm-ink-muted">Checked {time(health.checkedAt)}. Configured means settings are present, not that delivery has been verified.</p>
      </>}
      {live && <button type="button" disabled={loading} onClick={() => void refresh()} className="rounded-md border border-hm-border px-2 py-1 disabled:opacity-50">Refresh integration health</button>}
      <details>
        <summary className="cursor-pointer font-medium">Setup guide</summary>
        <ol className="mt-1 list-decimal space-y-1 pl-4 text-hm-ink-muted">
          <li>Set <code>HIVEMD_GITHUB_REPOSITORY</code> to owner/repository; add <code>HIVEMD_GITHUB_TOKEN</code> for private repository access.</li>
          <li>Set the Worker secret <code>HIVEMD_GITHUB_WEBHOOK_SECRET</code> and configure GitHub to send signed events to <code>/api/webhooks/github</code>.</li>
          <li>For recovery, set <code>HIVEMD_GITHUB_WEBHOOK_ID</code> and the repository-scoped <code>HIVEMD_GITHUB_WEBHOOK_TOKEN</code> secret with Webhooks read and write access.</li>
          <li>For background push, configure <code>HIVEMD_VAPID_PUBLIC_KEY</code>, <code>HIVEMD_VAPID_PRIVATE_KEY</code> as a secret, and <code>HIVEMD_VAPID_SUBJECT</code>. Select alert types and enable background notifications on this device.</li>
        </ol>
        <a className="text-hm-accent underline" href="https://github.com/pyaephyomaungdev/HiveMD#background-notifications-on-cloudflare" target="_blank" rel="noreferrer">Read setup instructions</a>
      </details>
      <button type="button" onClick={() => void testBrowserNotification()} className="rounded-md border border-hm-border px-2 py-1">Test browser notification</button>
      {testMessage && <p role="status">{testMessage}</p>}
    </div>
  </details>;
}
