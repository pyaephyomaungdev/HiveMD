import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  VaultPathError,
  assertWithinVault,
  inferNodeType,
  toVaultRelPath,
} from "../src/index.js";

const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((d) => rm(d, { recursive: true, force: true }))
  );
});

describe("path-guard", () => {
  it("resolves valid relative and nested paths inside the vault", async () => {
    const vault = await makeTempDir("hm-vault-");
    await mkdir(path.join(vault, "tasks"), { recursive: true });

    const resolved = await assertWithinVault(vault, "tasks/TASK-001.md");
    expect(toVaultRelPath(vault, resolved)).toBe("tasks/TASK-001.md");
  });

  it("rejects parent directory traversal outside the vault", async () => {
    const vault = await makeTempDir("hm-vault-");
    await expect(
      assertWithinVault(vault, "../outside-secret.md")
    ).rejects.toThrow(VaultPathError);
  });

  it("rejects null bytes in path", async () => {
    const vault = await makeTempDir("hm-vault-");
    await expect(
      assertWithinVault(vault, "tasks/bad\0file.md")
    ).rejects.toThrow(VaultPathError);
  });

  it("rejects symlinks pointing outside the vault", async () => {
    const vault = await makeTempDir("hm-vault-");
    const outside = await makeTempDir("hm-outside-");
    const secretFile = path.join(outside, "secret.md");
    await writeFile(secretFile, "top secret", "utf8");

    const linkPath = path.join(vault, "tasks");
    await symlink(outside, linkPath);

    await expect(
      assertWithinVault(vault, "tasks/secret.md")
    ).rejects.toThrow(VaultPathError);
  });

  it("infers node types from vault relative path", () => {
    expect(inferNodeType("tasks/TASK-001.md")).toBe("task");
    expect(inferNodeType("clusters/module-auth.md")).toBe("cluster");
    expect(inferNodeType("knowledge/auth-schema.md")).toBe("knowledge");
    expect(inferNodeType("logs/2026-12-08.md")).toBe("log");
    expect(inferNodeType("notes/misc.md")).toBe("knowledge");
  });
});
