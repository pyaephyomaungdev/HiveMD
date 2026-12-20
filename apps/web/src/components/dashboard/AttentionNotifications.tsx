import { IntegrationHealth } from "@/components/dashboard/IntegrationHealth";
import { useEffect, useState } from "react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Bell } from "lucide-react";
import { getTaskRecoveryState } from "@/data/task-recovery";
import type { TaskItem, TaskPullRequestReview } from "@/data/types";
import { dashboardPath } from "@/lib/dashboard-route";

type Reason = "lease" | "ci" | "review";
type Preferences = Record<Reason, boolean>;
const preferenceKey = "hivemd.attention.notifications";
const stateKey = "hivemd.attention.notification-state";
const inboxKey = "hivemd.attention.inbox";
const testPushKey = "hivemd.attention.test-push";
type TestPushStatus = { status: "queued" | "retrying" | "accepted"; attempts: number; nextRetryAt: string | null; error: string | null };
interface InboxEntry { id: string; taskId: string; workspaceId: string; reason: Reason; title: string; createdAt: string; read: boolean }
function readInbox(): InboxEntry[] {
  try { const data: unknown = JSON.parse(window.localStorage.getItem(inboxKey) ?? "[]"); return Array.isArray(data) ? data : []; }
  catch { return []; }
}
const defaults: Preferences = { lease: false, ci: false, review: false };
const labels: Record<Reason, string> = { lease: "Lease expired", ci: "CI failed", review: "Review needed" };

function loadPreferences(): Preferences {
  try { return { ...defaults, ...JSON.parse(window.localStorage.getItem(preferenceKey) ?? "{}") }; }
  catch { return defaults; }
}

export function AttentionNotifications({ live }: { live: boolean }) {
  const [preferences, setPreferences] = useState(loadPreferences);
  const [permission, setPermission] = useState(() => typeof Notification === "undefined" ? "unsupported" : Notification.permission);
  const [error, setError] = useState("");
  const [backgroundEnabled, setBackgroundEnabled] = useState(false);
  const [backgroundBusy, setBackgroundBusy] = useState(false);
  const [retrying, setRetrying] = useState(0);
  const [retryError, setRetryError] = useState<string | null>(null);
  const [webhookPending, setWebhookPending] = useState(0);
  const [webhookRecoveryConfigured, setWebhookRecoveryConfigured] = useState<boolean | null>(null);
  const [webhookLastStatus, setWebhookLastStatus] = useState<number | null>(null);
  const [testId, setTestId] = useState(() => { try { return window.localStorage.getItem(testPushKey) ?? ""; } catch { return ""; } });
  const [testStatus, setTestStatus] = useState<TestPushStatus | null>(null);
  const [testError, setTestError] = useState("");
  const [testBusy, setTestBusy] = useState(false);
  useEffect(() => {
    if (!live || !testId || testStatus?.status === "accepted") return;
    const controller = new AbortController();
    const refresh = async () => {
      try {
        const response = await fetch(`/api/push/test?id=${encodeURIComponent(testId)}`, { credentials: "same-origin", signal: controller.signal });
        if (response.status === 404) { setTestError("Test not found or the subscription expired. Enable background notifications and try again."); setTestStatus(null); setTestId(""); try { window.localStorage.removeItem(testPushKey); } catch { /* Storage may be unavailable. */ } return; }
        if (!response.ok) throw new Error("Could not check the test push status.");
        setTestStatus(await response.json() as TestPushStatus);
        setTestError("");
      } catch { if (!controller.signal.aborted) setTestError("Could not check the test push status. Try again when connected."); }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 5000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [live, testId, testStatus?.status]);

  const sendTestPush = async () => {
    setTestBusy(true);
    setTestError("");
    try {
      const registration = await navigator.serviceWorker.getRegistration("/");
      const subscription = await registration?.pushManager.getSubscription();
      if (!subscription) throw new Error("Enable background notifications on this device first.");
      const response = await fetch("/api/push/test", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: subscription.endpoint }) });
      const result = await response.json() as { id?: string; message?: string };
      if (!response.ok || !result.id) throw new Error(result.message ?? "Could not queue the test push.");
      setTestStatus({ status: "queued", attempts: 0, nextRetryAt: null, error: null });
      setTestId(result.id);
      try { window.localStorage.setItem(testPushKey, result.id); } catch { /* The status remains available while this tab is open. */ }
    } catch (cause) { setTestError(cause instanceof Error ? cause.message : "Could not queue the test push."); }
    finally { setTestBusy(false); }
  };
  useEffect(() => {
    if (!backgroundEnabled) return;
    const controller = new AbortController();
    const refresh = async () => {
      try {
        const response = await fetch("/api/push/status", { credentials: "same-origin", signal: controller.signal });
        if (response.ok) {
          const status = await response.json() as { retrying: number; exampleError: string | null; webhookPending: number; webhookLastStatus: number | null; webhookRecoveryConfigured: boolean };
          setRetrying(status.retrying);
          setRetryError(status.exampleError ?? null);
          setWebhookPending(status.webhookPending ?? 0);
          setWebhookRecoveryConfigured(status.webhookRecoveryConfigured ?? false);
          setWebhookLastStatus(status.webhookLastStatus ?? null);
          const registration = await navigator.serviceWorker.getRegistration("/");
          const subscription = await registration?.pushManager.getSubscription();
          if (!subscription) {
            setBackgroundEnabled(false);
            setError("Background subscription is missing. Enable it again.");
            return;
          }
          const check = await fetch("/api/push/check", { method: "POST", credentials: "same-origin", signal: controller.signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: subscription.endpoint }) });
          if (check.ok && !((await check.json()) as { registered: boolean }).registered) {
            setBackgroundEnabled(false);
            setError("Background subscription expired. Enable it again.");
          }
        }
      } catch { /* Keep the last status while offline. */ }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 30000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [backgroundEnabled]);
  useEffect(() => {
    if (!live || !("serviceWorker" in navigator)) return;
    void navigator.serviceWorker.getRegistration("/").then(async (registration) => {
      const subscription = await registration?.pushManager.getSubscription();
      if (!subscription) { setBackgroundEnabled(false); return; }
      const response = await fetch("/api/push/check", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: subscription.endpoint }) });
      setBackgroundEnabled(response.ok && Boolean(((await response.json()) as { registered: boolean }).registered));
    }).catch(() => setBackgroundEnabled(false));
  }, [live]);

  const saveBackgroundPreferences = async (subscription: PushSubscription, next: Preferences) => {
    const response = await fetch("/api/push/subscription", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...subscription.toJSON(), preferences: next }) });
    if (!response.ok) throw new Error("Could not save background notification settings.");
  };

  const enableBackground = async () => {
    setBackgroundBusy(true);
    setError("");
    try {
      if (!Object.values(preferences).some(Boolean)) throw new Error("Select at least one alert type first.");
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) throw new Error("Background notifications are unavailable in this browser.");
      const permissionResult = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
      setPermission(permissionResult);
      if (permissionResult !== "granted") throw new Error("Allow notifications in your browser settings.");
      const response = await fetch("/api/push/config", { credentials: "same-origin" });
      const config = response.ok ? await response.json() as { publicKey?: string } : null;
      if (!config?.publicKey) throw new Error("Background notifications are not configured for this workspace.");
      await navigator.serviceWorker.register("/push-sw.js", { scope: "/" });
      const registration = await navigator.serviceWorker.ready;
      const encoded = config.publicKey.replace(/-/g, "+").replace(/_/g, "/");
      const key = Uint8Array.from(atob(encoded.padEnd(Math.ceil(encoded.length / 4) * 4, "=")), (character) => character.charCodeAt(0));
      let existing = await registration.pushManager.getSubscription();
      if (existing) {
        const check = await fetch("/api/push/check", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: existing.endpoint }) });
        if (!check.ok) throw new Error("Could not verify the existing background subscription.");
        if (!((await check.json()) as { registered: boolean }).registered) {
          await existing.unsubscribe();
          existing = null;
        }
      }
      const subscription = existing ?? await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      try { await saveBackgroundPreferences(subscription, preferences); }
      catch (cause) { if (!existing) await subscription.unsubscribe(); throw cause; }
      setBackgroundEnabled(true);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not enable background notifications."); }
    finally { setBackgroundBusy(false); }
  };

  const disableBackground = async () => {
    setBackgroundBusy(true);
    try {
      const registration = await navigator.serviceWorker.getRegistration("/");
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription) {
        const response = await fetch("/api/push/subscription", { method: "DELETE", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: subscription.endpoint }) });
        if (!response.ok) throw new Error("Could not disable background notifications.");
        await subscription.unsubscribe();
      }
      setBackgroundEnabled(false);
      setError("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not disable background notifications."); }
    finally { setBackgroundBusy(false); }
  };
  const [inbox, setInbox] = useState(readInbox);
  const [workspaceId, setWorkspaceId] = useState<string>();
  const visibleInbox = inbox.filter((entry) => entry.workspaceId === workspaceId);
  const enabled = Object.values(preferences).some(Boolean);
  useEffect(() => {
    const syncStorage = (event: StorageEvent) => {
      if (event.key === preferenceKey) setPreferences(loadPreferences());
      if (event.key === inboxKey) setInbox(readInbox());
    };
    window.addEventListener("storage", syncStorage);
    return () => window.removeEventListener("storage", syncStorage);
  }, []);

  useEffect(() => {
    if (!live) return;
    const controller = new AbortController();
    const refreshInbox = async () => {
      try {
        const response = await fetch("/api/notifications", { credentials: "same-origin", signal: controller.signal });
        if (!response.ok) return;
        const result = await response.json() as { workspaceId: string; notifications: Array<Omit<InboxEntry, "title" | "read">> };
        if (controller.signal.aborted) return;
        const existing = readInbox();
        const known = new Set(existing.map((entry) => entry.id));
        const newEntries = result.notifications.filter((entry) => !known.has(entry.id)).map((entry) => ({ ...entry, title: "", read: false }));
        const entries = [...newEntries, ...existing].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 200);
        window.localStorage.setItem(inboxKey, JSON.stringify(entries));
        setWorkspaceId(result.workspaceId);
        setInbox(entries);
      } catch {
        // The device inbox remains available if the server cannot be reached.
      }
    };
    void refreshInbox();
    const timer = window.setInterval(() => void refreshInbox(), 30_000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [live]);

  const toggle = async (reason: Reason, checked: boolean) => {
    if (checked) {
      if (typeof Notification === "undefined") return;
      try {
        const result = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
        setPermission(result);
        if (result !== "granted") return;
      } catch {
        setError("Notification permission could not be requested.");
        return;
      }
    }
    const next = { ...preferences, [reason]: checked };
    if (backgroundEnabled) {
      try {
        const registration = await navigator.serviceWorker.getRegistration("/");
        const subscription = await registration?.pushManager.getSubscription();
        if (!subscription) throw new Error("Background subscription is missing. Enable it again.");
        await saveBackgroundPreferences(subscription, next);
      } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not update background settings."); return; }
    }
    setPreferences(next);
    try { window.localStorage.setItem(preferenceKey, JSON.stringify(next)); }
    catch { setError("Notification preferences could not be saved."); }
  };

  useEffect(() => {
    if (!live || !enabled || permission !== "granted") return;
    const controller = new AbortController();
    let running = false;
    const poll = async () => {
      if (running) return;
      running = true;
      try {
        const response = await fetch("/api/tasks?attention=1", { credentials: "same-origin", signal: controller.signal });
        if (!response.ok) return;
        const { tasks } = await response.json() as { tasks: TaskItem[] };
        setWorkspaceId(tasks[0]?.workspaceId);
        const reviewTasks = tasks.filter((task) => task.status === "review");
        const reviews: Record<string, TaskPullRequestReview> = {};
        const checked = new Set<string>();
        if (preferences.ci || preferences.review) {
          for (let offset = 0; offset < reviewTasks.length; offset += 8) {
            const batch = reviewTasks.slice(offset, offset + 8);
            const params = new URLSearchParams({ tasks: batch.map((task) => task.id).join(",") });
            const result = await fetch(`/api/tasks/review-status?${params}`, { credentials: "same-origin", signal: controller.signal });
            if (!result.ok) continue;
            Object.assign(reviews, ((await result.json()) as { reviews: Record<string, TaskPullRequestReview> }).reviews);
            batch.forEach((task) => checked.add(task.id));
          }
        }
        if (controller.signal.aborted) return;
        const old = JSON.parse(window.localStorage.getItem(stateKey) ?? "{}") as Record<string, boolean>;
        const next: Record<string, boolean> = {};
        const inboxEntries = readInbox();
        let inboxChanged = false;
        for (const task of tasks) {
          const review = reviews[task.id];
          const active: Record<Reason, boolean> = {
            lease: getTaskRecoveryState(task).leaseExpired,
            ci: task.status === "review" && review?.ci === "failed" && !review.stale,
            review: task.status === "review" && checked.has(task.id) && (!review || (!review.stale && (review.review === "needed" || review.review === "changes_requested"))),
          };
          for (const reason of Object.keys(labels) as Reason[]) {
            const key = `${task.workspaceId}:${task.id}:${reason}`;
            if ((reason === "ci" || reason === "review") && task.status === "review" && (!checked.has(task.id) || review?.stale || review?.status === "unavailable" || (reason === "ci" && review?.ci === "unknown") || (reason === "review" && review?.review === "unknown"))) {
              if (old[key]) next[key] = true;
              continue;
            }
            if (!preferences[reason] || !active[reason]) continue;
            next[key] = true;
            if (!old[key]) {
              inboxEntries.unshift({ id: crypto.randomUUID(), taskId: task.id, workspaceId: task.workspaceId, reason, title: task.title, createdAt: new Date().toISOString(), read: false });
              inboxChanged = true;
              const notification = new Notification(`${task.id} · ${labels[reason]}`, { body: task.title, tag: key });
              notification.onclick = () => { window.focus(); window.location.assign(dashboardPath({ tab: "board", taskId: task.id })); notification.close(); };
            }
          }
        }
        window.localStorage.setItem(stateKey, JSON.stringify(next));
        if (inboxChanged) {
          const entries = inboxEntries.slice(0, 200);
          window.localStorage.setItem(inboxKey, JSON.stringify(entries));
          setInbox(entries);
        }
        setError("");
      } catch (error) {
        if (!controller.signal.aborted) setError(error instanceof Error ? "Notifications could not check task status." : "Notifications are unavailable.");
      } finally { running = false; }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 30_000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [live, enabled, permission, preferences]);

  return <details className="relative">
    <summary className="flex h-8 cursor-pointer list-none items-center gap-1 rounded-md border border-hm-border px-2 text-[12px] text-hm-ink-muted" aria-label="Attention notification settings"><Bell className="h-4 w-4" /> Notifications</summary>
    <ScrollArea className="absolute right-0 z-30 mt-1 max-h-[min(80vh,42rem)] w-72 max-w-[calc(100vw-2rem)] rounded-md border border-hm-border bg-hm-surface text-[12px] shadow-lg" viewportClassName="max-h-[min(80vh,42rem)] p-3">
      <p className="mb-2 font-medium">Notify me about</p>
      {(Object.keys(labels) as Reason[]).map((reason) => <label key={reason} className="flex items-center gap-2 py-1"><input type="checkbox" checked={preferences[reason]} disabled={!live || permission === "unsupported"} onChange={(event) => void toggle(reason, event.target.checked)} />{labels[reason]}</label>)}
      <div className="mt-3 border-t border-hm-border pt-2">
        <h3 className="font-medium">Inbox · {visibleInbox.filter((entry) => !entry.read).length} unread</h3>
        {visibleInbox.length === 0 ? <p className="mt-1 text-hm-ink-muted">No notifications yet.</p> : <ScrollArea className="mt-1 h-56"><ul className="space-y-1">{visibleInbox.map((entry) => <li key={entry.id} className="border-b border-hm-border py-1">
          <a href={dashboardPath({ tab: "board", taskId: entry.taskId })} onClick={() => {
            const updated = readInbox().map((item) => item.id === entry.id ? { ...item, read: true } : item);
            window.localStorage.setItem(inboxKey, JSON.stringify(updated));
            setInbox(updated);
          }} className="block break-words text-hm-accent hover:underline">{!entry.read && "● "}{entry.taskId} · {labels[entry.reason]}{entry.title && ` · ${entry.title}`}</a>
          <time className="text-hm-ink-muted" dateTime={entry.createdAt}>{new Date(entry.createdAt).toLocaleString()}</time>
        </li>)}</ul></ScrollArea>}
      </div>
      {live && "serviceWorker" in navigator && <button type="button" disabled={backgroundBusy} onClick={() => void (backgroundEnabled ? disableBackground() : enableBackground())} className="mt-2 rounded-md border border-hm-border px-2 py-1 text-hm-ink disabled:opacity-50">{backgroundEnabled ? "Disable background notifications" : "Enable background notifications"}</button>}
      <p className="mt-2 text-hm-ink-muted">{backgroundEnabled ? "Background notifications are enabled on this device." : "Keep the HiveMD dashboard open in a browser tab to receive notifications."}</p>
      {backgroundEnabled && <button type="button" disabled={testBusy} onClick={() => void sendTestPush()} className="mt-2 rounded-md border border-hm-border px-2 py-1 text-hm-ink disabled:opacity-50">Send test push</button>}
      {testStatus && <p role="status" className="mt-1">{testStatus.status === "accepted" ? "Push service accepted the test. Check this device for a notification; acceptance does not confirm it was displayed." : testStatus.status === "retrying" ? `Test delivery failed and will retry${testStatus.nextRetryAt ? ` after ${new Date(testStatus.nextRetryAt).toLocaleString()}` : ""}${testStatus.error ? ` · ${testStatus.error}` : ""}.` : "Test queued. The worker checks the queue every minute; you can close this tab."}</p>}
      {testError && <p role="status">{testError}</p>}
      {backgroundEnabled && retrying > 0 && <p role="status">{retrying} notification{retrying === 1 ? "" : "s"} waiting to retry{retryError ? ` · ${retryError}` : ""}.</p>}
      {backgroundEnabled && webhookRecoveryConfigured === false && <p>GitHub webhook delivery recovery is not configured.</p>}
      {backgroundEnabled && webhookPending > 0 && <p role="status">{webhookPending} GitHub deliver{webhookPending === 1 ? "y" : "ies"} waiting for recovery.</p>}
      {backgroundEnabled && webhookLastStatus !== null && (webhookLastStatus < 200 || webhookLastStatus >= 300) && <p role="status">GitHub delivery recovery is unavailable{webhookLastStatus > 0 ? ` (HTTP ${webhookLastStatus})` : ""}. Check webhook settings and token access.</p>}
      {permission === "denied" && <p role="status">Allow notifications in your browser settings.</p>}
      {permission === "unsupported" && <p role="status">Browser notifications are unavailable.</p>}
      {!live && <p role="status">Notifications require a connected workspace.</p>}
      {error && <p role="status">{error}</p>}
      <IntegrationHealth live={live} />
    </ScrollArea>
  </details>;
}
