import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AttentionNotifications } from "@/components/dashboard/AttentionNotifications";
import { SAMPLE_TASKS } from "@/data/sample-data";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("sends selected attention notifications once and preserves state across remounts", async () => {
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) });
  const notify = vi.fn();
  class MockNotification {
    static permission = "granted";
    static requestPermission = vi.fn().mockResolvedValue("granted");
    onclick = null;
    close() {}
    constructor(title: string, options: NotificationOptions) { notify(title, options); }
  }
  vi.stubGlobal("Notification", MockNotification);
  const task = { ...SAMPLE_TASKS[0]!, status: "review", recovery: undefined };
  vi.stubGlobal("fetch", vi.fn(async (url: string) => url === "/api/notifications"
    ? Response.json({ workspaceId: task.workspaceId, notifications: [] })
    : url.startsWith("/api/tasks?") ? Response.json({ tasks: [task] })
    : Response.json({ reviews: { [task.id]: { status: "open", ci: "failed", review: "needed", url: "https://github.com/example/repo/pull/1" } } })));
  const view = render(<AttentionNotifications live />);
  fireEvent.click(screen.getByText("Notifications"));
  fireEvent.click(screen.getByLabelText("CI failed"));
  await waitFor(() => expect(notify).toHaveBeenCalledTimes(1));
  expect(notify).toHaveBeenCalledWith(expect.stringContaining("CI failed"), expect.objectContaining({ body: task.title }));
  expect(await screen.findByText("Inbox · 1 unread")).toBeVisible();
  expect(screen.getByRole("link", { name: new RegExp(task.id) })).toHaveAttribute("href", `/app/tasks/${task.id}`);
  view.unmount();
  render(<AttentionNotifications live />);
  await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledTimes(6));
  expect(notify).toHaveBeenCalledTimes(1);
});


it("loads server notifications even when no alert type is enabled", async () => {
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) });
  const task = SAMPLE_TASKS[0]!;
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ workspaceId: task.workspaceId, notifications: [{ id: "delivery", taskId: task.id, workspaceId: task.workspaceId, reason: "ci", createdAt: "2026-12-20T00:00:00Z" }] })));
  render(<AttentionNotifications live />);
  fireEvent.click(screen.getByText("Notifications"));
  expect(await screen.findByText("Inbox · 1 unread")).toBeVisible();
  expect(screen.getByRole("link", { name: new RegExp(task.id) })).toHaveAttribute("href", `/app/tasks/${task.id}`);
});

it("registers background push with the selected alert preferences", async () => {
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) });
  class MockNotification { static permission = "granted"; static requestPermission = vi.fn().mockResolvedValue("granted"); }
  vi.stubGlobal("Notification", MockNotification);
  vi.stubGlobal("PushManager", class {});
  const subscription = { endpoint: "https://fcm.googleapis.com/fcm/send/example", toJSON: () => ({ endpoint: "https://fcm.googleapis.com/fcm/send/example", keys: { p256dh: "key", auth: "auth" } }), unsubscribe: vi.fn().mockResolvedValue(true) };
  let current: typeof subscription | null = null;
  const registration = { pushManager: { getSubscription: vi.fn(async () => current), subscribe: vi.fn(async () => { current = subscription; return subscription; }) } };
  const serviceWorker = { ready: Promise.resolve(registration), getRegistration: vi.fn(async () => registration), register: vi.fn(async () => registration) };
  vi.stubGlobal("navigator", Object.create(navigator, { serviceWorker: { value: serviceWorker } }));
  const fetchMock = vi.fn(async (url: string) => {
    if (url === "/api/push/config") return Response.json({ publicKey: "BA" });
    if (url === "/api/push/check") return Response.json({ registered: true });
    if (url === "/api/notifications") return Response.json({ workspaceId: "ws", notifications: [] });
    if (url === "/api/tasks?attention=1") return Response.json({ tasks: [] });
    return Response.json({ saved: true, retrying: 0 });
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<AttentionNotifications live />);
  fireEvent.click(screen.getByText("Notifications"));
  fireEvent.click(screen.getByLabelText("CI failed"));
  fireEvent.click(await screen.findByRole("button", { name: "Enable background notifications" }));
  expect(await screen.findByRole("button", { name: "Disable background notifications" })).toBeVisible();
  const save = fetchMock.mock.calls.find(([url]) => url === "/api/push/subscription");
  expect(save).toBeDefined();
  expect(registration.pushManager.subscribe).toHaveBeenCalledOnce();
});
