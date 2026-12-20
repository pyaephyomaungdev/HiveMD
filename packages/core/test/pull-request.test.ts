import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchTaskPullRequest, fetchTaskPullRequestReview, parsePullRequestUrl } from "../src/tasks/pull-request.js";

afterEach(() => vi.unstubAllGlobals());

describe("GitHub task pull requests", () => {
  it("accepts only canonical GitHub pull request paths", () => {
    expect(parsePullRequestUrl("https://github.com/Example/Project/pull/42/")).toEqual({
      repository: "example/project",
      number: 42,
      url: "https://github.com/example/project/pull/42",
    });
    for (const url of [
      "https://github.com.example/project/pull/1",
      "https://github.com/example/../pull/1",
      "https://github.com/example/project/pull/1?token=data",
    ]) {
      expect(() => parsePullRequestUrl(url)).toThrow();
    }
  });

  it("separates PR files from merge files and preserves partial CI results", async () => {
    const head = "a".repeat(40);
    const merge = "b".repeat(40);
    const fetchGitHub = vi.fn(async (url: string, _options: RequestInit) => {
      if (url.endsWith("/pulls/42")) return Response.json({
        title: "Task",
        state: "closed",
        merged: true,
        merged_at: "2026-12-19T12:00:00Z",
        merge_commit_sha: merge,
        head: { sha: head },
        base: { ref: "main" },
        changed_files: 51,
      });
      if (url.includes("/check-runs")) return Response.json({
        total_count: 1,
        check_runs: [{ name: "Lint", status: "completed", conclusion: "success" }],
      });
      if (url.includes("/status?")) return new Response(null, { status: 403 });
      if (url.includes("/pulls/42/files")) return Response.json([{ filename: "pr.ts", status: "modified" }]);
      expect(url).toContain(merge);
      return Response.json({ files: [{ filename: "merge.ts", status: "added" }] });
    });
    vi.stubGlobal("fetch", fetchGitHub);
    const details = await fetchTaskPullRequest("https://github.com/example/project/pull/42", {
      repository: "example/other",
      token: "private",
    });
    expect(details).toMatchObject({
      status: "merged",
      mergeSha: merge,
      checks: [{ name: "Lint", result: "success" }],
      checksIncomplete: true,
      files: [{ path: "pr.ts" }],
      filesIncomplete: true,
      mergeFiles: [{ path: "merge.ts" }],
      mergeFilesIncomplete: false,
    });
    for (const [, options] of fetchGitHub.mock.calls) {
      expect(new Headers(options.headers).has("Authorization")).toBe(false);
      expect(options.redirect).toBe("error");
    }
  });

  it("reports a failed CI check and pending review for the current head", async () => {
    const head = "a".repeat(40);
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.endsWith("/pulls/42")) return Response.json({
        title: "Task", state: "open", merged: false, merged_at: null, merge_commit_sha: null,
        head: { sha: head }, base: { ref: "main" }, changed_files: 1, requested_reviewers: [{ login: "reviewer" }],
      });
      if (url.includes("/check-runs")) return Response.json({
        total_count: 1, check_runs: [{ name: "Build", status: "completed", conclusion: "failure" }],
      });
      if (url.includes("/status?")) return Response.json({ total_count: 0, statuses: [] });
      return Response.json([
        { user: { login: "reviewer" }, state: "APPROVED", commit_id: "b".repeat(40) },
      ]);
    }));
    expect(await fetchTaskPullRequestReview("https://github.com/example/project/pull/42")).toEqual({
      status: "open", ci: "failed", review: "needed", headSha: head,
    });
  });
});
