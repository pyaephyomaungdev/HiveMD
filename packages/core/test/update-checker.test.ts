import { beforeEach, describe, expect, it } from "vitest";
import {
  checkForUpdates,
  clearUpdateCheckCache,
  compareSemver,
} from "../src/system/update-checker.js";

describe("OTA update-checker", () => {
  beforeEach(() => {
    clearUpdateCheckCache();
  });

  it("compares semantic versions accurately", () => {
    expect(compareSemver("0.1.0", "0.2.0")).toBeGreaterThan(0);
    expect(compareSemver("0.1.0", "v0.1.1")).toBeGreaterThan(0);
    expect(compareSemver("1.2.3", "1.2.3")).toBe(0);
    expect(compareSemver("1.2.3", "1.2.2")).toBeLessThan(0);
  });

  it("detects newer version from npm registry and caches result", async () => {
    let calls = 0;
    const mockFetch = (async () => {
      calls += 1;
      return new Response(JSON.stringify({ version: "0.3.0" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as typeof fetch;

    const first = await checkForUpdates({
      currentVersion: "0.1.0",
      fetchImpl: mockFetch,
    });
    expect(first.updateAvailable).toBe(true);
    expect(first.latestVersion).toBe("0.3.0");
    expect(first.source).toBe("npm");

    const second = await checkForUpdates({
      currentVersion: "0.1.0",
      fetchImpl: mockFetch,
    });
    expect(second.latestVersion).toBe("0.3.0");
    expect(calls).toBe(1);
  });

  it("falls back cleanly to offline state when network fails", async () => {
    const failingFetch = (async () => {
      throw new Error("Network offline");
    }) as typeof fetch;

    const res = await checkForUpdates({
      currentVersion: "0.1.0",
      fetchImpl: failingFetch,
    });
    expect(res.updateAvailable).toBe(false);
    expect(res.latestVersion).toBeNull();
    expect(res.source).toBe("offline");
  });
});
