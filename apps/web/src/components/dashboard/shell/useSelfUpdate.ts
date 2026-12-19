import { useState } from "react";
import type { HivemarkStore } from "@/data/use-hivemark";

export type SelfUpdateState = "idle" | "updating" | "restarting" | "copied" | "copy-error";

/**
 * One-click self-update: asks the local server to update and restart, polls
 * health until it is back, and falls back to copying the CLI update command.
 */
export function useSelfUpdate(
  store: Pick<HivemarkStore, "refresh" | "updateInfo">
) {
  const [updateState, setUpdateState] = useState<SelfUpdateState>("idle");

  const handleSelfUpdate = async () => {
    if (updateState === "updating" || updateState === "restarting") return;
    setUpdateState("updating");
    try {
      const res = await fetch("/api/system/update", {
        method: "POST",
        credentials: "same-origin",
      });
      if (res.ok) {
        const data = (await res.json()) as {
          updated?: boolean;
          restarting?: boolean;
        };
        if (data.restarting) {
          setUpdateState("restarting");
          const deadline = Date.now() + 15_000;
          const poll = async () => {
            while (Date.now() < deadline) {
              await new Promise((r) => window.setTimeout(r, 800));
              try {
                const h = await fetch("/api/health", {
                  credentials: "same-origin",
                });
                if (h.ok) {
                  window.location.reload();
                  return;
                }
              } catch {
                // Server is still restarting
              }
            }
            setUpdateState("idle");
          };
          void poll();
          return;
        }
        await store.refresh();
        setUpdateState("idle");
        return;
      }
    } catch {
      // Fall back to copying the CLI update command
    }

    const cmd =
      store.updateInfo?.updateCommand ?? "npm install -g hivemd@latest";
    try {
      await navigator.clipboard.writeText(cmd);
      setUpdateState("copied");
      window.setTimeout(() => setUpdateState("idle"), 2000);
    } catch {
      setUpdateState("copy-error");
    }
  };

  return { updateState, handleSelfUpdate };
}
