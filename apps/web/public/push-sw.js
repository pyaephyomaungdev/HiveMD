/* global self, URL */
self.addEventListener("push", (event) => {
  let message;
  try { message = event.data?.json(); } catch { return; }
  if (!message || typeof message.workspaceId !== "string" || message.workspaceId.length > 120) return;
  if (message.reason === "test") {
    event.waitUntil(self.registration.showNotification("HiveMD test notification", {
      body: "Background push reached this browser.",
      tag: `${message.workspaceId}:test`,
      data: { test: true },
    }));
    return;
  }
  if (typeof message.taskId !== "string" || !/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(message.taskId) || !["lease", "ci", "review"].includes(message.reason)) return;
  const labels = { lease: "Lease expired", ci: "CI failed", review: "Review needed" };
  event.waitUntil(self.registration.showNotification(`${message.taskId} · ${labels[message.reason]}`, {
    tag: `${message.workspaceId}:${message.taskId}:${message.reason}`,
    data: { taskId: message.taskId },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const taskId = event.notification.data?.taskId;
  const test = event.notification.data?.test === true;
  if (!test && (typeof taskId !== "string" || !/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(taskId))) return;
  const target = new URL(test ? "/app" : `/app/tasks/${encodeURIComponent(taskId)}`, self.location.origin).href;
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (clients) => {
    const client = clients.find((item) => new URL(item.url).origin === self.location.origin);
    if (client) { await client.navigate(target); return client.focus(); }
    return self.clients.openWindow(target);
  }));
});
