import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { selectWorkspaceVault } from "../src/index.js";
import {
  TESTS, cli, commit, createTask, daemon, git, home, makeRepo, repoA, repoB, setUpProjects, tearDownProjects, temp, vault,
  vaultFiles, withServer, type Call,
} from "./cli-harness.js";

vi.setConfig({ testTimeout: 60_000 });

let vaultB = "";

beforeEach(async () => {
  setUpProjects();
  vaultB = path.join(home, ".hivemd", "vaults", "b");
  mkdirSync(vaultB, { recursive: true });
  cli(repoA, ["bind", "--vault", vault]);
  cli(repoB, ["bind", "--vault", vaultB]);
  // The global config in these tests names project A's vault, which holds this task.
  await withServer({ cwd: repoA }, async (call) => {
    await createTask(call, { title: "Secret plan of A" });
  });
});
afterEach(tearDownProjects);

/** Every tool, so that a tool added later cannot skip the check. */
async function expectNothingReachable(call: Call, client: Client): Promise<string> {
  const { tools } = await client.listTools();
  expect(tools.length).toBeGreaterThanOrEqual(19);
  const args = {
    task_id: "TASK-001", title: "t", objective: "o", query: "Secret", path_or_slug: "TASK-001", path: "knowledge/x.md",
    content: "x", notes: "n", summary: "s", next_step: "n", stage: "editing", claimed_at: new Date().toISOString(),
    checkpoint_id: "1", link_id: "1", url: "https://github.com/example/project-a/pull/1", previous_agent_stopped: true,
    evidence: { git_commit: { commitSha: git(repoB, "rev-parse", "HEAD") }, test_output: TESTS },
  };
  let message = "";
  for (const { name, inputSchema } of tools) {
    const accepted = Object.fromEntries(Object.entries(args).filter(([key]) => key in (inputSchema.properties ?? {})));
    const raw = await client.callTool({ name, arguments: accepted });
    const text = (raw.content as Array<{ text: string }>)[0]!.text;
    expect(raw.isError, `${name}: ${text}`).toBe(true);
    expect(text).not.toContain("Secret plan");
    if (!text.includes("Input validation error")) {
      expect(JSON.parse(text).error, name).toBe("RepositoryBindingError");
      message = JSON.parse(text).message;
    }
  }
  expect((await client.listResources()).resources.map(({ uri }) => uri)).not.toContain("hivemark://vault/note/task-001");
  for (const uri of ["hivemark://board/summary", "hivemark://vault/note/task-001"]) {
    await expect(client.readResource({ uri })).rejects.toThrow();
  }
  expect((await call("list_tasks")).data.tasks).toBeUndefined();
  return message;
}

function connected(options: Omit<Parameters<typeof withServer>[0], "onClient">, use: (call: Call, client: Client) => Promise<void>) {
  let client: Client;
  return withServer({ ...options, onClient: (value) => (client = value) }, (call) => use(call, client));
}

describe("one global config for every project", () => {
  it("opens the vault of the project the client works in, not the one it names", async () => {
    for (const where of [{ cwd: repoB }, { cwd: daemon, roots: () => [repoB] }]) {
      await withServer(where, async (call) => {
        expect(JSON.stringify((await call("list_tasks")).data)).not.toContain("Secret plan");
        expect((await call("search_vault_notes", { query: "Secret" })).data.results).toEqual([]);
        const id = await createTask(call, { title: "Task of B" });
        expect((await call("claim_next_task", { task_id: id })).data.repository.root).toBe(repoB);
        const wrong = await call("complete_task", {
          task_id: id, evidence: { git_commit: { commitSha: git(repoA, "rev-parse", "HEAD") }, test_output: TESTS },
        });
        expect(wrong).toMatchObject({ error: true, data: { error: "EvidenceGateError" } });
        const right = await call("complete_task", {
          task_id: id, evidence: { git_commit: { commitSha: git(repoB, "rev-parse", "HEAD") }, test_output: TESTS },
        });
        expect(right.data.task.status).toBe("done");
      });
    }
    expect(readdirSync(path.join(vault, "tasks"))).toEqual(["TASK-001.md"]);
  });

  it("works from a linked worktree outside the project folder", async () => {
    const linked = path.join(temp, "elsewhere");
    git(repoB, "worktree", "add", "-q", "-b", "feat/linked", linked);
    const head = commit(linked, "linked.txt");
    for (const where of [{ cwd: linked }, { cwd: daemon, roots: () => [linked] }]) {
      await withServer(where, async (call) => {
        const id = await createTask(call);
        const claim = await call("claim_next_task", { task_id: id, worktree: true });
        expect(claim.data.worktree.path).toBe(path.join(repoB, ".hivemd", "worktrees", id));
        expect(git(claim.data.worktree.path, "rev-parse", "HEAD")).toBe(head);
      });
    }
    expect(existsSync(path.join(linked, ".hivemd"))).toBe(false);
  });

  it("refuses every tool, reads included, when no vault belongs to the open project", async () => {
    const other = makeRepo("project-c", "https://github.com/example/project-c.git");
    const before = vaultFiles("TASK-001");
    await connected({ cwd: other }, async (call, client) => {
      const message = await expectNothingReachable(call, client);
      expect(message).toContain("example/project-c");
      expect(message).toContain("hivemd bind");
      expect(message).not.toMatch(/project-[ab]\b/);
    });
    expect(vaultFiles("TASK-001")).toBe(before);
    expect(existsSync(path.join(other, ".hivemd"))).toBe(false);
  });

  it("refuses every tool when the project cannot be identified", async () => {
    const plain = path.join(temp, "plain");
    mkdirSync(plain);
    for (const where of [
      { cwd: daemon },
      { cwd: "/" },
      // A client that supports roots is believed over the folder it starts servers in.
      { cwd: repoA, roots: () => [] },
      { cwd: repoA, roots: () => [plain] },
    ]) {
      await connected(where, async (call, client) => {
        await expectNothingReachable(call, client);
      });
    }
  });

  it("refuses when two projects are open, and when the client fails to answer", async () => {
    await connected({ cwd: repoA, roots: () => [repoA, repoB] }, async (call, client) => {
      expect(await expectNothingReachable(call, client)).toContain("More than one repository is open");
    });
    await withServer({
      cwd: repoA,
      roots: () => {
        throw new Error("no answer");
      },
    }, async (call) => {
      expect(await call("list_tasks")).toMatchObject({ error: true, data: { error: "RepositoryBindingError" } });
    });
  });

  it("accepts several folders of one repository", async () => {
    const linked = path.join(temp, "elsewhere");
    git(repoA, "worktree", "add", "-q", "-b", "feat/linked", linked);
    const plain = path.join(temp, "plain");
    mkdirSync(plain);
    await withServer({ cwd: daemon, roots: () => [repoA, linked, plain] }, async (call) => {
      expect((await call("list_tasks")).error).toBe(false);
    });
  });

  it("follows the client when it switches projects", async () => {
    let open = [repoA];
    await connected({ cwd: daemon, roots: () => open }, async (call, client) => {
      expect(JSON.stringify((await call("list_tasks")).data)).toContain("Secret plan");
      open = [repoB];
      await client.sendRootsListChanged();
      expect(JSON.stringify((await call("list_tasks")).data)).not.toContain("Secret plan");
      open = [];
      await client.sendRootsListChanged();
      expect((await call("list_tasks")).error).toBe(true);
    });
  });

  it("is no way in for an agent that names a path or another project's task", async () => {
    await withServer({ cwd: repoB }, async (call) => {
      for (const file of [path.join(vault, "tasks", "TASK-001.md"), "../../vault/tasks/TASK-001.md"]) {
        expect(JSON.stringify(await call("read_vault_note", { path_or_slug: file }))).not.toContain("Secret plan");
      }
      expect((await call("get_task", { task_id: "TASK-001" })).error).toBe(true);
    });
  });
});

describe("server scoped with --repo", () => {
  const args = () => ["--vault", vault, "--repo", repoA];

  it("serves clients that cannot name a workspace", async () => {
    for (const where of [{ cwd: daemon }, { cwd: "/" }, { cwd: daemon, roots: () => [] }, { cwd: repoA, roots: () => [repoA] }]) {
      await withServer({ ...where, args: args() }, async (call) => {
        expect(JSON.stringify((await call("list_tasks")).data)).toContain("Secret plan");
      });
    }
  });

  it("refuses every tool in a workspace known to be another repository", async () => {
    for (const where of [{ cwd: repoB }, { cwd: daemon, roots: () => [repoB] }]) {
      await connected({ ...where, args: args() }, async (call, client) => {
        await expectNothingReachable(call, client);
      });
    }
  });
});

describe("configs without local paths", () => {
  it("find the vault from the workspace, and create none when there is none", async () => {
    const printed = cli(temp, ["print-mcp", "--portable"]);
    const entry = JSON.parse(printed.stdout).mcpServers.hivemd;
    expect(entry).toEqual({ command: "npx", args: ["-y", "hivemd@latest"] });
    await withServer({ cwd: repoA, args: entry.args.slice(2) }, async (call) => {
      expect(JSON.stringify((await call("list_tasks")).data)).toContain("Secret plan");
    });

    const inside = makeRepo("project-c");
    await withServer({ cwd: inside, args: [] }, async (call) => {
      expect((await call("list_tasks")).data.message).toContain("hivemd init");
    });
    expect(existsSync(path.join(inside, ".hivemd"))).toBe(false);
    mkdirSync(path.join(inside, ".hivemd", "vault"), { recursive: true });
    await withServer({ cwd: inside, args: [] }, async (call) => {
      const id = await createTask(call);
      expect(existsSync(path.join(inside, ".hivemd", "vault", "tasks", `${id}.md`))).toBe(true);
    });
  });

  it("are written for files tracked by Git, keeping what is there", () => {
    const file = path.join(repoB, ".cursor", "mcp.json");
    mkdirSync(path.dirname(file));
    writeFileSync(file, JSON.stringify({ mcpServers: { polar: { url: "https://example.com" } }, extra: 1 }));
    git(repoB, "add", ".");
    const connect = (...args: string[]) => cli(repoB, ["connect", "--scope", "project", "--ide", "cursor,claude-code", ...args]);

    const before = readFileSync(file, "utf8");
    const token = connect("--url", "https://team.example.com/api/mcp", "--token", "hmd_agent_secret");
    expect(token.status).toBe(1);
    expect(token.stderr).toContain("tracked by Git");
    const unregistered = path.join(home, "unregistered");
    mkdirSync(unregistered);
    expect(connect("--vault", unregistered).stderr).toContain("hivemd bind");
    expect(readFileSync(file, "utf8")).toBe(before);
    expect(existsSync(path.join(repoB, ".mcp.json"))).toBe(false);

    const result = connect("--vault", vaultB);
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({
      mcpServers: { polar: { url: "https://example.com" }, hivemd: { command: "npx", args: ["-y", "hivemd@latest"] } },
      extra: 1,
    });
    // The untracked file next to it can name this machine's paths.
    expect(readFileSync(path.join(repoB, ".mcp.json"), "utf8")).toContain(vaultB);
  });
});

describe("selectWorkspaceVault", () => {
  const select = (options: Parameters<typeof selectWorkspaceVault>[0] = {}) =>
    selectWorkspaceVault({ cwd: daemon, homeDir: home, ...options });

  it("asks for a choice when a project has two vaults, unless the config names one", async () => {
    const second = path.join(home, "second");
    mkdirSync(second);
    cli(repoA, ["bind", "--vault", second]);
    await expect(select({ roots: [repoA] })).rejects.toThrow("More than one vault");
    expect(await select({ roots: [repoA], vaultPath: second })).toMatchObject({ vaultPath: second, repoRoot: repoA });
  });

  it("does not take the vault in a home folder kept in Git for the open project's", async () => {
    git(home, "init", "-q");
    const folder = path.join(home, "notes");
    mkdirSync(folder);
    await expect(select({ roots: [folder], vaultPath: vault })).rejects.toThrow(/No HiveMD vault(?!.*project-a)/);
  });

  it("stops on a damaged or outdated registration", async () => {
    git(repoA, "remote", "set-url", "origin", "https://github.com/example/renamed");
    await expect(select({ roots: [repoA], vaultPath: vault })).rejects.toThrow("--force");
    writeFileSync(path.join(home, ".hivemd", "repositories.json"), "{");
    await expect(select({ roots: [repoB], vaultPath: vault })).rejects.toThrow("Could not read");
  });
});
