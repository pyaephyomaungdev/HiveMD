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
  vi.stubGlobal("fetch", vi.fn(async (url: string) => url.startsWith("/api/tasks?")
    ? Response.json({ tasks: [task] })
    : Response.json({ reviews: { [task.id]: { status: "open", ci: "failed", review: "needed", url: "https://github.com/example/repo/pull/1" } } })));
  const view = render(<AttentionNotifications live />);
  fireEvent.click(screen.getByText("Notifications"));
  fireEvent.click(screen.getByLabelText("CI failed"));
  await waitFor(() => expect(notify).toHaveBeenCalledTimes(1));
  expect(notify).toHaveBeenCalledWith(expect.stringContaining("CI failed"), expect.objectContaining({ body: task.title }));
  view.unmount();
  render(<AttentionNotifications live />);
  await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledTimes(4));
  expect(notify).toHaveBeenCalledTimes(1);
});
