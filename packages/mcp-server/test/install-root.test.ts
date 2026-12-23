import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolveHivemdSourceCheckout } from "../src/install-root.js";

const tempDirs: string[] = [];
afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

async function fakeRepo(pkgName: string): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "hm-root-"));
  tempDirs.push(dir);
  await mkdir(path.join(dir, ".git"));
  await mkdir(path.join(dir, "scripts"));
  await writeFile(path.join(dir, "scripts", "install-global.mjs"), "");
  await writeFile(path.join(dir, "package.json"), JSON.stringify({ name: pkgName }));
  return dir;
}

describe("resolveHivemdSourceCheckout", () => {
  it("finds the HiveMD checkout above the running module", async () => {
    const repo = await fakeRepo("hivemd");
    const nested = path.join(repo, "packages", "mcp-server", "dist");
    await mkdir(nested, { recursive: true });
    expect(resolveHivemdSourceCheckout({ fromDir: nested })).toBe(repo);
  });

  it("still recognises a checkout from before the monorepo was renamed", async () => {
    const repo = await fakeRepo("hivemark");
    expect(resolveHivemdSourceCheckout({ fromDir: repo })).toBe(repo);
  });

  it("never treats a user's project as the HiveMD checkout", async () => {
    const project = await fakeRepo("my-app");
    const outside = await mkdtemp(path.join(os.tmpdir(), "hm-global-"));
    tempDirs.push(outside);
    expect(
      resolveHivemdSourceCheckout({ fromDir: outside, fallbackDirs: [project] })
    ).toBeNull();
  });

  it("accepts the HiveMD checkout as an explicit fallback", async () => {
    const repo = await fakeRepo("hivemd");
    const outside = await mkdtemp(path.join(os.tmpdir(), "hm-global-"));
    tempDirs.push(outside);
    expect(
      resolveHivemdSourceCheckout({ fromDir: outside, fallbackDirs: [repo] })
    ).toBe(repo);
  });
});
