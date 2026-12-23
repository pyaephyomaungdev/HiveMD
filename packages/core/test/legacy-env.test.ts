import { describe, expect, it } from "vitest";
import { applyLegacyEnv, withLegacyEnv } from "../src/index.js";

describe("legacy HIVEMARK_* environment variables", () => {
  it("copies legacy names to HIVEMD_* and reports them", () => {
    const env: Record<string, unknown> = { HIVEMARK_API_PORT: "5000", PATH: "/bin" };
    expect(applyLegacyEnv(env)).toEqual(["HIVEMARK_API_PORT"]);
    expect(env.HIVEMD_API_PORT).toBe("5000");
  });

  it("lets the new name win", () => {
    const env: Record<string, unknown> = { HIVEMARK_API_PORT: "5000", HIVEMD_API_PORT: "6000" };
    expect(applyLegacyEnv(env)).toEqual([]);
    expect(env.HIVEMD_API_PORT).toBe("6000");
  });

  it("leaves the input untouched in withLegacyEnv", () => {
    const binding = { prepare: () => null };
    const env = { DB: binding, HIVEMARK_ADMIN_TOKEN: "secret" };
    const mapped = withLegacyEnv(env) as typeof env & { HIVEMD_ADMIN_TOKEN?: string };
    expect(mapped.HIVEMD_ADMIN_TOKEN).toBe("secret");
    expect(mapped.DB).toBe(binding);
    expect(env).not.toHaveProperty("HIVEMD_ADMIN_TOKEN");
  });
});
