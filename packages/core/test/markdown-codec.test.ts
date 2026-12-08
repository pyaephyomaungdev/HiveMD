import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  MarkdownCodecError,
  parseMarkdownDocument,
  parseTaskDocument,
  serializeMarkdownDocument,
  upsertMarkdownSection,
  writeVaultFileAtomic,
} from "../src/index.js";

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((d) => rm(d, { recursive: true, force: true }))
  );
});

const SAMPLE_TASK_MD = `---
id: TASK-042
title: Move login validation messages to i18n JSON
status: ready
complexity: low
preferred_model: null
cluster: "[[module-auth]]"
depends_on:
  - "[[TASK-040]]"
related_docs:
  - "[[auth-schema]]"
  - "[[i18n-guide]]"
assignee: null
resolved_model: null
evidence_required:
  - git_commit
  - test_output
obsidian_tags:
  - auth
  - i18n
---

## Objective
Login form validation error message တွေကို hardcoded text ကနေ i18n JSON ဖိုင်ထဲ ပြောင်းထည့်ပေးရန်။

## Agent Handoff Notes
- [Antigravity]: Schema ကို [[auth-schema]] မှာ အတည်ပြုပြီးပါပြီ။

## Evidence (Auto-filled by Hivemark MCP on completion)
`;

describe("markdown-codec", () => {
  it("parses task frontmatter and preserves unknown Obsidian keys", () => {
    const parsed = parseTaskDocument(SAMPLE_TASK_MD, "tasks/TASK-042.md");
    expect(parsed.task.id).toBe("TASK-042");
    expect(parsed.task.status).toBe("ready");
    expect(parsed.task.complexity).toBe("low");
    expect(parsed.extraFrontmatter).toEqual({
      obsidian_tags: ["auth", "i18n"],
    });
    expect(parsed.wikilinks.map((w) => w.targetSlug)).toContain("auth-schema");

    const serialized = serializeMarkdownDocument(
      { ...parsed.task, ...parsed.extraFrontmatter },
      parsed.body
    );
    const reparsed = parseTaskDocument(serialized, "tasks/TASK-042.md");
    expect(reparsed.extraFrontmatter).toEqual({
      obsidian_tags: ["auth", "i18n"],
    });
    expect(reparsed.task.title).toBe(parsed.task.title);
  });

  it("rejects unsafe YAML tags via JSON_SCHEMA", () => {
    const unsafeMd = `---
id: TASK-999
title: !!js/function "function(){return 1}"
---
Body`;
    expect(() => parseMarkdownDocument(unsafeMd, "tasks/TASK-999.md")).toThrow(
      MarkdownCodecError
    );
  });

  it("appends and replaces level-2 sections cleanly", () => {
    const appended = upsertMarkdownSection(
      "## Objective\nDo work.\n\n## Agent Handoff Notes\n- [A]: Start\n",
      "Agent Handoff Notes",
      "- [B]: Next",
      "append"
    );
    expect(appended).toContain("- [A]: Start\n- [B]: Next");

    const replaced = upsertMarkdownSection(
      appended,
      "Evidence (Auto-filled by Hivemark MCP on completion)",
      "- Commit: `abc1234`",
      "replace"
    );
    expect(replaced).toContain("- Commit: `abc1234`");
  });

  it("writes files atomically and leaves no temp files behind", async () => {
    const vault = await mkdtemp(path.join(os.tmpdir(), "hm-codec-"));
    tempDirs.push(vault);

    const { absPath, contentHash } = await writeVaultFileAtomic(
      vault,
      "tasks/TASK-042.md",
      SAMPLE_TASK_MD
    );

    const written = await readFile(absPath, "utf8");
    expect(written).toBe(SAMPLE_TASK_MD.replace(/\r\n/g, "\n"));
    expect(contentHash).toMatch(/^[0-9a-f]{64}$/);

    const tmpEntries = await readdir(path.join(vault, ".hivemark", ".tmp"));
    expect(tmpEntries).toEqual([]);
  });
});
