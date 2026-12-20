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
  const [inbox, setInbox] = useState(readInbox);
  const [workspaceId, setWorkspaceId] = useState<string>();
  const visibleInbox = inbox.filter((entry) => entry.workspaceId === workspaceId);
  const enabled = Object.values(preferences).some(Boolean);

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
    <div className="absolute right-0 z-30 mt-1 w-64 rounded-md border border-hm-border bg-hm-surface p-3 text-[12px] shadow-lg">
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
      <p className="mt-2 text-hm-ink-muted">Keep the HiveMD dashboard open in a browser tab to receive notifications.</p>
      {permission === "denied" && <p role="status">Allow notifications in your browser settings.</p>}
      {permission === "unsupported" && <p role="status">Browser notifications are unavailable.</p>}
      {!live && <p role="status">Notifications require a connected workspace.</p>}
      {error && <p role="status">{error}</p>}
    </div>
  </details>;
}
