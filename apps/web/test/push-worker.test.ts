// @vitest-environment node
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";

it("shows a push notification without open windows and opens the task on click", async () => {
  type TestEvent = { data?: { json: () => unknown }; notification?: { data: { taskId?: string; test?: boolean }; close: () => void }; waitUntil: (promise: Promise<unknown>) => void };
  const listeners: Record<string, (event: TestEvent) => void> = {};
  const showNotification = vi.fn().mockResolvedValue(undefined);
  const openWindow = vi.fn().mockResolvedValue(undefined);
  const self = {
    addEventListener: (name: string, listener: (event: TestEvent) => void) => { listeners[name] = listener; },
    registration: { showNotification },
    location: { origin: "https://hivemd.example" },
    clients: { matchAll: vi.fn().mockResolvedValue([]), openWindow },
  };
  const source = await readFile(new URL("../public/push-sw.js", import.meta.url), "utf8");
  runInNewContext(source, { self, URL });
  let pushWork: Promise<unknown> | undefined;
  listeners.push!({ data: { json: () => ({ workspaceId: "workspace", taskId: "TASK-001", reason: "ci" }) }, waitUntil: (promise: Promise<unknown>) => { pushWork = promise; } });
  await pushWork;
  expect(showNotification).toHaveBeenCalledWith("TASK-001 · CI failed", expect.objectContaining({ tag: "workspace:TASK-001:ci" }));
  let clickWork: Promise<unknown> | undefined;
  listeners.notificationclick!({ notification: { data: { taskId: "TASK-001" }, close: vi.fn() }, waitUntil: (promise: Promise<unknown>) => { clickWork = promise; } });
  await clickWork;
  expect(openWindow).toHaveBeenCalledWith("https://hivemd.example/app/tasks/TASK-001");
  listeners.push!({ data: { json: () => ({ workspaceId: "workspace", taskId: "", reason: "test" }) }, waitUntil: (promise: Promise<unknown>) => { pushWork = promise; } });
  await pushWork;
  expect(showNotification).toHaveBeenCalledWith("HiveMD test notification", expect.objectContaining({ body: "Background push reached this browser." }));
  listeners.notificationclick!({ notification: { data: { test: true }, close: vi.fn() }, waitUntil: (promise: Promise<unknown>) => { clickWork = promise; } });
  await clickWork;
  expect(openWindow).toHaveBeenCalledWith("https://hivemd.example/app");
});
