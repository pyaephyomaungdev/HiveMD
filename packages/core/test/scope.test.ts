import { describe, expect, it } from "vitest";
import {
  TaskScopeError,
  findOutOfScopeFiles,
  findScopeOverlaps,
  isPathInScope,
  normalizeScopePattern,
  normalizeTaskScope,
  parseTaskScope,
  scopePatternsOverlap,
  scopesOverlap,
} from "../src/index.js";

describe("normalizeScopePattern", () => {
  it("canonicalizes separators and prefixes", () => {
    expect(normalizeScopePattern("./apps\\web/")).toBe("apps/web");
    expect(normalizeScopePattern("/packages//db/src")).toBe("packages/db/src");
    expect(normalizeScopePattern(".")).toBe("**");
    expect(normalizeScopePattern("")).toBe("**");
  });

  it("rejects paths that escape the repository", () => {
    expect(() => normalizeScopePattern("../secrets")).toThrow(TaskScopeError);
    expect(() => normalizeTaskScope(["apps/../../x"])).toThrow(TaskScopeError);
  });
});

describe("parseTaskScope", () => {
  it("accepts a string or a list and dedupes", () => {
    expect(parseTaskScope({ scope: "apps/web/**" })).toEqual(["apps/web/**"]);
    expect(parseTaskScope({ scope: ["a/b", "./a/b", 3, ""] })).toEqual(["a/b"]);
    expect(parseTaskScope({})).toEqual([]);
    expect(parseTaskScope(null)).toEqual([]);
  });

  it("widens invalid entries to the whole repo instead of dropping them", () => {
    expect(parseTaskScope({ scope: ["../x"] })).toEqual(["**"]);
  });
});

describe("scopePatternsOverlap", () => {
  const cases: Array<[string, string, boolean]> = [
    ["apps/web", "apps/web", true],
    ["apps/web", "apps/web/src/App.tsx", true],
    ["apps/web", "apps/worker", false],
    ["apps/web/a.ts", "apps/web/b.ts", false],
    ["apps/web/**", "apps/web/src/App.tsx", true],
    ["apps/web/**", "apps/api/src/main.ts", false],
    ["apps/*/src/main.ts", "apps/api/src/main.ts", true],
    ["apps/*/src/main.ts", "apps/api/src/other.ts", false],
    ["apps/*/src/**", "apps/web", true],
    ["apps/*/src/**", "apps/web/public", false],
    ["apps/**/src/*.ts", "apps/web/modules", true],
    ["apps/w?b/src/**", "apps/api", false],
    ["apps", "apps/web/**", true],
    ["**/*.test.ts", "apps/web/test/app.test.ts", true],
    // A plain path reserves its subtree, even if its last segment contains a dot.
    ["**/*.test.ts", "apps/web/src/app.ts", true],
    ["apps/web/**", "apps/worker/**", false],
    ["apps/**", "apps/web/*.ts", true],
    ["**", "anything/at/all", true],
  ];
  for (const [a, b, expected] of cases) {
    it(`${a} vs ${b} -> ${expected}`, () => {
      expect(scopePatternsOverlap(a, b)).toBe(expected);
      expect(scopePatternsOverlap(b, a)).toBe(expected);
    });
  }
});

describe("scopesOverlap", () => {
  it("never conflicts when either scope is empty", () => {
    expect(scopesOverlap([], ["**"])).toBe(false);
    expect(scopesOverlap(["**"], [])).toBe(false);
  });

  it("reports overlapping pairs", () => {
    expect(
      findScopeOverlaps(["apps/web/**", "docs"], ["packages/db", "docs/api.md"])
    ).toEqual([["docs", "docs/api.md"]]);
  });
});

describe("isPathInScope", () => {
  it("checks files against a scope", () => {
    expect(isPathInScope("apps/web/src/App.tsx", ["apps/web/**"])).toBe(true);
    expect(isPathInScope("apps/web/src/App.tsx", ["apps/web"])).toBe(true);
    expect(isPathInScope("apps/api/main.ts", ["apps/web"])).toBe(false);
    expect(isPathInScope("anything", [])).toBe(true);
  });
});

describe("findOutOfScopeFiles", () => {
  it("lists files a commit changed outside the scope", () => {
    expect(
      findOutOfScopeFiles(["apps/web/a.ts", "README.md", "apps/api/b.ts"], ["apps/web/**"])
    ).toEqual(["README.md", "apps/api/b.ts"]);
    expect(findOutOfScopeFiles(["anything"], [])).toEqual([]);
  });
});
