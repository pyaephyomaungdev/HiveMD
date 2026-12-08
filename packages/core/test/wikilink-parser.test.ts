import { describe, expect, it } from "vitest";
import {
  TaskFrontmatterSchema,
  extractTaskFrontmatterEdges,
  extractWikilinks,
  normalizeSlug,
} from "../src/index.js";

describe("wikilink-parser", () => {
  it("normalizes slugs consistently", () => {
    expect(normalizeSlug("./knowledge/Auth-Schema.md")).toBe("knowledge/auth-schema");
    expect(normalizeSlug("TASK-042")).toBe("task-042");
  });

  it("extracts standard, aliased, and heading wikilinks", () => {
    const md = `See [[auth-schema]], [[i18n-guide|i18n Guide]], and [[module-auth#Tasks]].`;
    const links = extractWikilinks(md);
    expect(links.map((l) => l.targetSlug)).toEqual([
      "auth-schema",
      "i18n-guide",
      "module-auth",
    ]);
    expect(links[1]?.alias).toBe("i18n Guide");
    expect(links[2]?.heading).toBe("Tasks");
  });

  it("ignores wikilinks inside fenced code blocks and inline code", () => {
    const md = [
      "Real link [[TASK-040]] here.",
      "Inline `[[ignored-inline]]` here.",
      "```ts",
      'const x = "[[ignored-fenced]]";',
      "```",
      "Another real [[auth-schema]].",
    ].join("\n");

    const links = extractWikilinks(md);
    expect(links.map((l) => l.targetSlug)).toEqual(["task-040", "auth-schema"]);
  });

  it("extracts typed edges from task frontmatter", () => {
    const fm = TaskFrontmatterSchema.parse({
      id: "TASK-042",
      title: "Test",
      cluster: "[[module-auth]]",
      depends_on: ["[[TASK-040]]"],
      related_docs: ["[[auth-schema]]", "i18n-guide"],
    });

    const edges = extractTaskFrontmatterEdges(fm);
    expect(edges).toEqual([
      { targetSlug: "module-auth", edgeType: "cluster", raw: "[[module-auth]]" },
      { targetSlug: "task-040", edgeType: "depends_on", raw: "[[TASK-040]]" },
      { targetSlug: "auth-schema", edgeType: "related_doc", raw: "[[auth-schema]]" },
      { targetSlug: "i18n-guide", edgeType: "related_doc", raw: "i18n-guide" },
    ]);
  });
});
