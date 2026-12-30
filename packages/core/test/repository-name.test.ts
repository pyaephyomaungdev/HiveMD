import { describe, expect, it } from "vitest";
import { HivemdConfigSchema, normalizeRepositoryName } from "../src/index.js";

describe("normalizeRepositoryName", () => {
  it.each([
    ["https://github.com/Example/Project.git", "github.com/example/project"],
    ["https://user:secret@github.com/example/project", "github.com/example/project"],
    ["git@github.com:example/project.git", "github.com/example/project"],
    ["ssh://git@git.example.com:2222/group/sub/project.git", "git.example.com/group/sub/project"],
    ["example/project", "github.com/example/project"],
    ["gitlab.com/example/project", "gitlab.com/example/project"],
  ])("reads %s", (value, expected) => {
    expect(normalizeRepositoryName(value)).toBe(expected);
  });

  it.each(["", "project", "/srv/git/project.git", "../project", "C:\\code\\project", "file:///srv/project", "example/..", "https://github.com/only"])(
    "has no portable name for %j",
    (value) => {
      expect(normalizeRepositoryName(value)).toBeUndefined();
    }
  );

  it("rejects an unusable repository in config.yaml", () => {
    expect(HivemdConfigSchema.safeParse({ repository: "example/project" }).success).toBe(true);
    expect(HivemdConfigSchema.safeParse({ repository: "/srv/project" }).success).toBe(false);
  });
});
