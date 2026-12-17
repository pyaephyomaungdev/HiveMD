import { describe, expect, it } from "vitest";
import { parseScopeInput } from "../src/components/dashboard/CreateTaskDialog";

describe("parseScopeInput", () => {
  it("splits on newlines and commas, trims, normalizes and dedupes", () => {
    expect(parseScopeInput(" apps/web/** \n./packages/db, apps\\api\n\napps/web/**")).toEqual({
      scope: ["apps/web/**", "packages/db", "apps/api"],
      error: null,
    });
  });

  it("rejects paths that leave the repository", () => {
    const res = parseScopeInput("apps/../../etc");
    expect(res.scope).toEqual([]);
    expect(res.error).toMatch(/inside the repository/);
  });

  it("returns an empty scope for blank input", () => {
    expect(parseScopeInput("  \n ")).toEqual({ scope: [], error: null });
  });
});
