import { afterEach, describe, expect, it, vi } from "vitest";
import { verifyGitHubCheckpoint } from "../src/tasks/remote-commit.js";

const commit = "a".repeat(40);
const head = "b".repeat(40);
const git = { commit_sha: commit, published_branch: "handoff/task-42" };
const access = { repository: "example/project" };

afterEach(() => vi.unstubAllGlobals());

describe("GitHub checkpoint verification", () => {
  it("uses the immutable branch head to confirm ancestry", async () => {
    const provider = vi.fn()
      .mockResolvedValueOnce(Response.json({ commit: { sha: head } }))
      .mockResolvedValueOnce(Response.json({ status: "ahead" }));
    vi.stubGlobal("fetch", provider);
    expect(await verifyGitHubCheckpoint(git, access)).toMatchObject({ status: "verified", headSha: head });
    expect(provider.mock.calls.map(([url]) => url)).toEqual([
      "https://api.github.com/repos/example/project/branches/handoff%2Ftask-42",
      `https://api.github.com/repos/example/project/compare/${commit}...${head}?per_page=1`,
    ]);
  });

  it.each([["behind"], ["diverged"]])("distinguishes a branch that does not contain the checkpoint (%s)", async (status) => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(Response.json({ commit: { sha: head } }))
      .mockResolvedValueOnce(Response.json({ status })));
    expect(await verifyGitHubCheckpoint(git, access)).toMatchObject({ status: "commit_not_on_branch" });
  });

  it.each([[200, "branch_missing"], [404, "access_required"], [403, "access_required"], [429, "unavailable"]])(
    "uses a repository-access probe after a branch 404 (response %i)",
    async (status, expected) => {
      vi.stubGlobal("fetch", vi.fn()
        .mockResolvedValueOnce(new Response(null, { status: 404 }))
        .mockResolvedValueOnce(new Response(null, { status })));
      expect(await verifyGitHubCheckpoint(git, access)).toMatchObject({ status: expected });
    }
  );

  it("keeps invalid repository names and branch paths away from GitHub", async () => {
    const provider = vi.fn();
    vi.stubGlobal("fetch", provider);
    expect(await verifyGitHubCheckpoint(git, { repository: "https://elsewhere.example/repo" }))
      .toMatchObject({ status: "repository_unconfigured" });
    expect(await verifyGitHubCheckpoint({ ...git, published_branch: "handoff/../private" }, access))
      .toMatchObject({ status: "checkpoint_incomplete" });
    expect(provider).not.toHaveBeenCalled();
  });
});
