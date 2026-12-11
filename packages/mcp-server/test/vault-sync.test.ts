import { cp, mkdtemp, rm, unlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { SqliteHivemarkRepository } from "@hivemark/db";
import { VaultSyncService } from "../src/index.js";

const tempDirs: string[] = [];

async function makeTempVault(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "hm-vsync-"));
  tempDirs.push(dir);
  const repoRoot = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../.."
  );
  await cp(path.join(repoRoot, "templates", "sample-vault"), dir, {
    recursive: true,
  });
  return dir;
}

function waitForEvent(
  timeoutMs = 20000
): {
  promise: Promise<string>;
  resolve: (val: string) => void;
} {
  let resolveFn!: (val: string) => void;
  const promise = new Promise<string>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Timed out after ${timeoutMs}ms waiting for chokidar`)),
      timeoutMs
    );
    resolveFn = (val: string) => {
      clearTimeout(timer);
      resolve(val);
    };
  });
  return { promise, resolve: resolveFn };
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((d) => rm(d, { recursive: true, force: true }))
  );
});

describe("VaultSyncService", () => {
  it("indexes sample-vault nodes, edges, and tasks and skips unchanged files", async () => {
    const vault = await makeTempVault();
    const repo = new SqliteHivemarkRepository(":memory:");
    const ws = await repo.ensureWorkspace({
      slug: "sample",
      name: "Sample",
      vaultPath: vault,
    });

    const sync = new VaultSyncService({
      vaultPath: vault,
      workspaceId: ws.id,
      repo,
    });

    const first = await sync.syncAll();
    expect(first.scanned).toBe(6);
    expect(first.synced).toBe(6);

    const second = await sync.syncFile("tasks/TASK-042.md");
    expect(second.skipped).toBe(true);

    const task42 = await repo.getTask(ws.id, "TASK-042");
    expect(task42?.status).toBe("ready");
    expect(task42?.clusterSlug).toBe("module-auth");

    const deps = await repo.getTaskDependencies(ws.id, "TASK-042");
    expect(deps).toEqual(["TASK-040"]);

    await repo.close();
  });

  it("watches live file additions and deletions with chokidar", async () => {
    const vault = await makeTempVault();
    const repo = new SqliteHivemarkRepository(":memory:");
    const ws = await repo.ensureWorkspace({
      slug: "watch",
      name: "Watch",
      vaultPath: vault,
    });

    const addedEvent = waitForEvent();
    const deletedEvent = waitForEvent();

    const sync = new VaultSyncService({
      vaultPath: vault,
      workspaceId: ws.id,
      repo,
      onSynced: (relPath) => {
        if (relPath === "knowledge/live-note.md") {
          addedEvent.resolve(relPath);
        }
      },
      onDeleted: (relPath) => {
        if (relPath === "knowledge/live-note.md") {
          deletedEvent.resolve(relPath);
        }
      },
    });

    await sync.syncAll();
    await sync.startWatching();

    const notePath = path.join(vault, "knowledge", "live-note.md");
    await writeFile(notePath, "# Live Note\nLinked to [[auth-schema]].\n", "utf8");
    expect(await addedEvent.promise).toBe("knowledge/live-note.md");

    const indexed = await repo.getNodeByRelPath(
      ws.id,
      "knowledge/live-note.md"
    );
    expect(indexed?.title).toBe("Live Note");

    await unlink(notePath);
    expect(await deletedEvent.promise).toBe("knowledge/live-note.md");

    const removed = await repo.getNodeByRelPath(
      ws.id,
      "knowledge/live-note.md"
    );
    expect(removed).toBeNull();

    await sync.stop();
    await repo.close();
  }, 30000);
});
