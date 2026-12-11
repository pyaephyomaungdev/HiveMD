import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolveCurrentVersion } from "../src/version.js";

describe("resolveCurrentVersion", () => {
  const originalEnv = process.env.npm_package_version;
  const originalName = process.env.npm_package_name;
  let tempDir: string | null = null;

  afterEach(() => {
    if (originalEnv === undefined) {
      delete process.env.npm_package_version;
    } else {
      process.env.npm_package_version = originalEnv;
    }
    if (originalName === undefined) {
      delete process.env.npm_package_name;
    } else {
      process.env.npm_package_name = originalName;
    }
    if (tempDir) {
      rmSync(tempDir, { recursive: true, force: true });
      tempDir = null;
    }
  });

  it("prefers npm_package_version when set by an external package", () => {
    process.env.npm_package_name = "hivemd";
    process.env.npm_package_version = "0.2.0";
    expect(resolveCurrentVersion(path.join(os.tmpdir(), "hivemd-no-pkg"))).toBe("0.2.0");
  });

  it("ignores npm_package_version injected by @hivemark/mcp-server itself", () => {
    process.env.npm_package_name = "@hivemark/mcp-server";
    process.env.npm_package_version = "0.0.1";
    expect(resolveCurrentVersion()).not.toBe("0.0.1");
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
