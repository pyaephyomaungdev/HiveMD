import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolveCurrentVersion } from "../src/version.js";

describe("resolveCurrentVersion", () => {
  const originalEnv = process.env.npm_package_version;
  let tempDir: string | null = null;

  afterEach(() => {
    if (originalEnv === undefined) {
      delete process.env.npm_package_version;
    } else {
      process.env.npm_package_version = originalEnv;
    }
    if (tempDir) {
      rmSync(tempDir, { recursive: true, force: true });
      tempDir = null;
    }
  });

  it("prefers npm_package_version when set", () => {
    process.env.npm_package_version = "0.2.0";
    expect(resolveCurrentVersion()).toBe("0.2.0");
  });

  it("reads version from adjacent package.json when npm_package_version is unset", () => {
    delete process.env.npm_package_version;
    tempDir = mkdtempSync(path.join(os.tmpdir(), "hivemd-version-"));
    writeFileSync(
      path.join(tempDir, "package.json"),
      JSON.stringify({ name: "hivemd", version: "0.1.9" }),
      "utf8"
    );

    expect(resolveCurrentVersion(tempDir)).toBe("0.1.9");
  });

  it("falls back to root package.json when running inside the monorepo", () => {
    delete process.env.npm_package_version;
    const rootPkg = JSON.parse(
      readFileSync(path.resolve(import.meta.dirname, "../../../package.json"), "utf8")
    ) as { version: string };
    expect(resolveCurrentVersion()).toBe(rootPkg.version);
  });
});
