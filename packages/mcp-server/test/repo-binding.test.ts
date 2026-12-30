import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HivemdService, bindRepository, resolveRepositoryBinding } from "../src/index.js";

// These run the built command line, the way an MCP host starts it.
const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist/cli.js");
const TESTS = { command: "pnpm test", exitCode: 0, summary: "3 passed" };

// Each case starts several real servers.
vi.setConfig({ testTimeout: 60_000 });

let temp = "";
let home = "";
let vault = "";
let daemon = "";
let repoA = "";
let repoB = "";

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", ["-c", "user.name=Agent", "-c", "user.email=agent@hivemd.test", ...args], {
    cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function commit(cwd: string, file: string): string {
  writeFileSync(path.join(cwd, file), `${file}\n`);
  git(cwd, "add", file);
  git(cwd, "commit", "-q", "-m", `add ${file}`);
  return git(cwd, "rev-parse", "HEAD");
}

function makeRepo(name: string, origin?: string): string {
  const dir = path.join(temp, name);
  mkdirSync(dir);
  git(dir, "init", "-q", "-b", "main");
  if (origin) git(dir, "remote", "add", "origin", origin);
  commit(dir, `${name}.txt`);
  return dir;
}

function childEnv(extra: Record<string, string> = {}): Record<string, string> {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name, value]) => value !== undefined && !/^(HIVEMD|HIVEMARK|GIT)_|^DATABASE_URL$/.test(name))
  ) as Record<string, string>;
  return { ...env, HOME: home, USERPROFILE: home, ...extra };
}

function cli(cwd: string, args: string[], extra?: Record<string, string>) {
  return spawnSync(process.execPath, [CLI, ...args], { cwd, env: childEnv(extra), encoding: "utf8" });
}

type Call = (name: string, args?: Record<string, unknown>) => Promise<{ error: boolean; data: any }>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** `args` is everything after `npx -y hivemd@latest`. */
async function withServer<T>(
  options: { cwd: string; args?: string[]; env?: Record<string, string> },
  use: (call: Call) => Promise<T>
): Promise<T> {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [CLI, ...(options.args ?? ["--vault", vault]), "--no-watch"],
    cwd: options.cwd,
    env: childEnv(options.env),
    stderr: "ignore",
  });
  const client = new Client({ name: "repo-binding-test", version: "1.0.0" });
  await client.connect(transport);
  try {
    return await use(async (name, args = {}) => {
      const result = await client.callTool({ name, arguments: args });
      const [content] = result.content as Array<{ text: string }>;
      return { error: Boolean(result.isError), data: JSON.parse(content!.text) };
    });
  } finally {
    await client.close();
  }
}

async function createTask(call: Call, extra: Record<string, unknown> = {}): Promise<string> {
  return (await call("create_task", { title: "Task", objective: "Do it", ...extra })).data.task.id;
}

const vaultFiles = (id: string) => readFileSync(path.join(vault, "tasks", `${id}.md`), "utf8");

beforeEach(() => {
  temp = realpathSync(mkdtempSync(path.join(os.tmpdir(), "hm-binding-")));
  home = path.join(temp, "home");
  vault = path.join(home, ".hivemd", "vault");
  mkdirSync(vault, { recursive: true });
  // The reported case: the host starts servers inside its own empty Git repository.
  daemon = path.join(temp, "daemon");
  mkdirSync(daemon);
  git(daemon, "init", "-q");
  repoA = makeRepo("project-a", "https://github.com/example/project-a.git");
  repoB = makeRepo("project-b", "git@github.com:example/project-b.git");
});

afterEach(() => {
  rmSync(temp, { recursive: true, force: true });
});

describe("repository binding through the command line", () => {
  it("refuses work that needs Git when a vault has no repository, wherever the server starts", async () => {
    for (const cwd of [daemon, repoB, temp]) {
      await withServer({ cwd }, async (call) => {
        const id = await createTask(call);
        const before = vaultFiles(id);
        for (const args of [{ task_id: id }, { task_id: id, worktree: true }, {}]) {
          const claim = await call("claim_next_task", args);
          expect(claim).toMatchObject({ error: true, data: { error: "RepositoryBindingError" } });
          expect(claim.data.message).toContain("hivemd bind");
        }
        const done = await call("complete_task", {
          task_id: id,
          evidence: { git_commit: { commitSha: git(repoB, "rev-parse", "HEAD") }, test_output: TESTS },
        });
        expect(done).toMatchObject({ error: true, data: { error: "EvidenceGateError" } });
        expect(vaultFiles(id)).toBe(before);
      });
    }
    expect(existsSync(path.join(repoB, ".hivemd"))).toBe(false);
  });

  it("still lets a vault without a repository run tasks that need no commit", async () => {
    await withServer({ cwd: daemon }, async (call) => {
      await createTask(call);
      const notes = await createTask(call, { evidence_required: ["test_output"] });
      const claim = await call("claim_next_task");
      expect(claim.data).toMatchObject({ claimed: true, task: { id: notes } });
      const done = await call("complete_task", { task_id: notes, evidence: { test_output: TESTS } });
      expect(done.data.task.status).toBe("done");
    });
  });

  it("uses the registered repository from any folder, and a running server picks it up", async () => {
    await withServer({ cwd: daemon }, async (call) => {
      const id = await createTask(call, { scope: ["feature.txt"] });
      expect((await call("claim_next_task", { task_id: id })).error).toBe(true);

      const bind = cli(repoA, ["bind", "--vault", vault]);
      expect(bind.status, bind.stderr).toBe(0);

      const claim = await call("claim_next_task", { task_id: id, worktree: true });
      expect(claim.data).toMatchObject({
        claimed: true, repository: { name: "github.com/example/project-a", root: repoA },
      });
      const worktree: string = claim.data.worktree.path;
      expect(worktree).toBe(path.join(repoA, ".hivemd", "worktrees", id));
      const sha = commit(worktree, "feature.txt");
      commit(worktree, "extra.txt");

      const progress = await call("report_progress", {
        task_id: id, claimed_at: claim.data.task.claimedAt, stage: "review", summary: "Ready", next_step: "Complete",
      });
      expect(progress.data.checkpoint.git).toMatchObject({ branch: `hivemd/${id.toLowerCase()}`, dirty: false });

      const evidence = (commitSha: string) => ({ git_commit: { commitSha }, test_output: TESTS });
      for (const bad of [
        `${sha.slice(0, 8)}${"0".repeat(32)}`,
        git(repoB, "rev-parse", "HEAD"),
        "f".repeat(40),
      ]) {
        const rejected = await call("complete_task", { task_id: id, evidence: evidence(bad) });
        expect(rejected).toMatchObject({ error: true, data: { error: "EvidenceGateError" } });
      }
      const outside = git(worktree, "rev-parse", "HEAD");
      const done = await call("complete_task", { task_id: id, evidence: evidence(outside) });
      expect(done.data).toMatchObject({
        task: { status: "done" }, outOfScopeFiles: ["extra.txt"], worktree: { removed: true },
      });
      expect(existsSync(worktree)).toBe(false);
      expect(existsSync(path.join(daemon, ".hivemd"))).toBe(false);
    });
  });

  it("treats a linked worktree outside the main checkout as the same repository", async () => {
    const linked = path.join(temp, "gm-linked");
    git(repoA, "worktree", "add", "-q", "-b", "feat/linked", linked);
    const linkedHead = commit(linked, "linked.txt");
    cli(repoA, ["bind", "--vault", vault]);

    const started = await withServer({ cwd: linked }, async (call) => {
      const id = await createTask(call);
      const claim = await call("claim_next_task", { task_id: id, agent_id: "a", worktree: true });
      // Kept in the main checkout, but branched from the worktree the agent is in.
      expect(claim.data.worktree.path).toBe(path.join(repoA, ".hivemd", "worktrees", id));
      expect(git(claim.data.worktree.path, "rev-parse", "HEAD")).toBe(linkedHead);
      return { id, claimedAt: claim.data.task.claimedAt as string, path: claim.data.worktree.path as string };
    });
    const sha = commit(started.path, "work.txt");

    // Another host continues from a different folder with an explicit linked root.
    await withServer({ cwd: daemon, args: ["--vault", vault, "--repo", linked] }, async (call) => {
      const progress = await call("report_progress", {
        task_id: started.id, agent_id: "a", claimed_at: started.claimedAt, stage: "review", summary: "Saved", next_step: "Finish",
      });
      expect(progress.data.checkpoint.git.commit_sha).toBe(sha);
      await call("release_task_lock", { task_id: started.id, agent_id: "a" });
      const resumed = await call("resume_task", { task_id: started.id, agent_id: "b", previous_agent_stopped: true });
      expect(resumed.data).toMatchObject({ claimed: true, worktree: { path: started.path, created: false } });
      const done = await call("complete_task", {
        task_id: started.id, agent_id: "b", evidence: { git_commit: { commitSha: sha }, test_output: TESTS },
      });
      expect(done.data).toMatchObject({ task: { status: "done" }, worktree: { removed: true } });
    });
    expect(existsSync(linked)).toBe(true);
  });

  it("refuses a server started for a repository the vault does not belong to", async () => {
    cli(repoA, ["bind", "--vault", vault]);
    const { id, claimedAt } = await withServer({ cwd: repoA }, async (call) => {
      const task = await createTask(call);
      const claim = await call("claim_next_task", { task_id: task, agent_id: "a" });
      return { id: task, claimedAt: claim.data.task.claimedAt as string };
    });
    const before = vaultFiles(id);

    for (const options of [
      { cwd: repoB, args: ["--vault", vault, "--repo", repoB] },
      { cwd: repoA, env: { HIVEMD_REPO_ROOT: repoB } },
    ]) {
      await withServer(options, async (call) => {
        const calls = [
          await call("claim_next_task"),
          await call("report_progress", { task_id: id, agent_id: "a", claimed_at: claimedAt, stage: "editing", summary: "x", next_step: "y" }),
          await call("complete_task", {
            task_id: id, agent_id: "a", evidence: { git_commit: { commitSha: git(repoB, "rev-parse", "HEAD") }, test_output: TESTS },
          }),
        ];
        for (const result of calls) {
          expect(result).toMatchObject({ error: true, data: { error: "RepositoryBindingError" } });
          expect(result.data.message).toContain("Use a separate vault");
        }
        expect((await call("get_task", { task_id: id })).data.checkpoints).toEqual([]);
      });
    }
    expect(vaultFiles(id)).toBe(before);
  });

  it("keeps a task in the repository that claimed it when the vault itself names none", async () => {
    const id = await withServer({ cwd: daemon, args: ["--vault", vault, "--repo", repoA] }, async (call) => {
      const task = await createTask(call);
      const claim = await call("claim_next_task", { task_id: task, agent_id: "a", worktree: true });
      await call("report_progress", {
        task_id: task, agent_id: "a", claimed_at: claim.data.task.claimedAt, stage: "editing", summary: "x", next_step: "y",
      });
      await call("release_task_lock", { task_id: task, agent_id: "a" });
      return task;
    });
    // Same task ID and branch name in the other repository.
    git(repoB, "branch", `hivemd/${id.toLowerCase()}`);

    await withServer({ cwd: daemon, args: ["--vault", vault, "--repo", repoB] }, async (call) => {
      for (const [tool, args] of [
        ["claim_next_task", { task_id: id }],
        ["resume_task", { task_id: id, previous_agent_stopped: true }],
        ["complete_task", { task_id: id, evidence: { git_commit: { commitSha: git(repoB, "rev-parse", "HEAD") }, test_output: TESTS } }],
      ] as const) {
        expect(await call(tool, args)).toMatchObject({ error: true, data: { error: "RepositoryBindingError" } });
      }
      // The queue skips it and still serves this repository's own tasks.
      expect((await call("claim_next_task")).data).toMatchObject({ claimed: false });
      const own = await createTask(call);
      expect((await call("claim_next_task")).data).toMatchObject({ claimed: true, task: { id: own } });
    });

    // A second clone of the same remote is the same repository.
    const clone = path.join(temp, "clone-a");
    git(temp, "clone", "-q", repoA, clone);
    git(clone, "remote", "set-url", "origin", "git@github.com:Example/Project-A.git");
    await withServer({ cwd: daemon, args: ["--vault", vault, "--repo", clone] }, async (call) => {
      expect((await call("claim_next_task", { task_id: id })).data.claimed).toBe(true);
    });
  });

  it("keeps two projects with their own vaults independent", async () => {
    const vaultB = path.join(repoB, ".hivemd", "vault");
    mkdirSync(vaultB, { recursive: true });
    cli(repoA, ["bind", "--vault", vault]);
    const roots = await Promise.all([vault, vaultB].map((target) =>
      withServer({ cwd: daemon, args: ["--vault", target] }, async (call) => {
        const id = await createTask(call);
        const claim = await call("claim_next_task", { task_id: id });
        return [id, claim.data.repository.root];
      })
    ));
    expect(roots).toEqual([["TASK-001", repoA], ["TASK-001", repoB]]);
  });

  it("ignores GIT_DIR inherited from the host", async () => {
    cli(repoA, ["bind", "--vault", vault]);
    await withServer({ cwd: daemon, env: { GIT_DIR: path.join(repoB, ".git"), GIT_WORK_TREE: repoB } }, async (call) => {
      const id = await createTask(call);
      expect((await call("claim_next_task", { task_id: id })).data.repository.root).toBe(repoA);
    });
  });
});

describe("hivemd bind", () => {
  it("does not replace another repository unless forced, and saves nothing on failure", () => {
    const registry = path.join(home, ".hivemd", "repositories.json");
    expect(cli(daemon, ["bind", "--vault", vault, "--repo", temp]).status).toBe(1);
    expect(existsSync(registry)).toBe(false);

    expect(cli(repoA, ["bind", "--vault", vault]).status).toBe(0);
    const saved = readFileSync(registry, "utf8");
    const refused = cli(repoB, ["bind", "--vault", vault]);
    expect(refused.status).toBe(1);
    expect(refused.stderr).toContain("already registered");
    expect(readFileSync(registry, "utf8")).toBe(saved);

    expect(cli(repoB, ["bind", "--vault", vault, "--force"]).status).toBe(0);
    expect(JSON.parse(readFileSync(registry, "utf8")).vaults[vault].root).toBe(repoB);
  });

  it("rejects --repo without a path instead of ignoring it", () => {
    const result = cli(repoA, ["--vault", vault, "--repo"]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("--repo needs a path");
  });
});

describe("resolveRepositoryBinding", () => {
  const resolve = (options: Partial<Parameters<typeof resolveRepositoryBinding>[0]> = {}) =>
    resolveRepositoryBinding({ vaultPath: vault, cwd: daemon, homeDir: home, ...options });

  it("checks the repository declared in config.yaml", async () => {
    const declared = "example/project-a";
    expect(await resolve({ declared })).toMatchObject({ status: "unbound" });
    expect(await resolve({ declared, cwd: repoB })).toMatchObject({ status: "unbound" });
    expect(await resolve({ declared, cwd: repoA })).toMatchObject({ status: "bound", source: "cwd", root: repoA });
    expect(await resolve({ declared, explicitRoot: repoB })).toMatchObject({ status: "refused" });
    await expect(bindRepository({ vaultPath: vault, repoRoot: repoB, declared, homeDir: home })).rejects.toThrow("no such remote");
    // A fork keeps its own origin and lists the shared repository as another remote.
    git(repoB, "remote", "add", "upstream", "https://github.com/example/project-a");
    expect(await resolve({ declared, explicitRoot: repoB })).toMatchObject({ status: "bound", repository: "github.com/example/project-a" });
  });

  it("does not take a dotfiles repository or the vault's own Git history for the project", async () => {
    git(home, "init", "-q");
    expect(await resolve({ cwd: home })).toMatchObject({ status: "unbound" });
    git(vault, "init", "-q");
    expect(await resolve({ cwd: vault })).toMatchObject({ status: "unbound" });
  });

  it("refuses a different repository for a vault kept inside a project", async () => {
    const vaultPath = path.join(repoA, ".hivemd", "vault");
    mkdirSync(vaultPath, { recursive: true });
    expect(await resolve({ vaultPath })).toMatchObject({ status: "bound", source: "vault", root: repoA });
    expect(await resolve({ vaultPath, explicitRoot: repoB })).toMatchObject({ status: "refused" });
  });

  it("refuses a registration whose folder is gone, changed identity, or cannot be read", async () => {
    const { registryPath } = await bindRepository({ vaultPath: vault, repoRoot: repoA, homeDir: home });
    git(repoA, "remote", "set-url", "origin", "https://github.com/example/other");
    expect(await resolve()).toMatchObject({ status: "refused", reason: expect.stringContaining("example/other") });
    rmSync(repoA, { recursive: true });
    expect(await resolve()).toMatchObject({ status: "refused", reason: expect.stringContaining("missing") });
    writeFileSync(registryPath, "{");
    expect(await resolve({ explicitRoot: repoB })).toMatchObject({ status: "refused" });
  });
});

describe("generated MCP configs", () => {
  const serverArgs = (command: string[]) => {
    expect(command.slice(0, 3)).toEqual(["npx", "-y", "hivemd@latest"]);
    return command.slice(3);
  };

  it("names the repository in every project config, and each one starts a working server", async () => {
    const targets = "claude-code,cursor,codex,opencode";
    const result = cli(repoA, ["connect", "--vault", vault, "--scope", "project", "--ide", targets]);
    expect(result.status, result.stderr).toBe(0);

    const json = (file: string) => JSON.parse(readFileSync(path.join(repoA, file), "utf8"));
    const claude = json(".mcp.json").mcpServers.hivemd;
    const cursor = json(".cursor/mcp.json").mcpServers.hivemd;
    const toml = /^args = (\[.*\])$/m.exec(readFileSync(path.join(repoA, ".codex/config.toml"), "utf8"));
    const commands: string[][] = [
      [claude.command, ...claude.args],
      [cursor.command, ...cursor.args],
      ["npx", ...JSON.parse(toml![1]!)],
      json("opencode.json").mcp.hivemd.command,
    ];
    for (const command of commands) {
      const args = serverArgs(command);
      expect(args).toEqual(["--vault", vault, "--repo", repoA]);
      await withServer({ cwd: daemon, args }, async (call) => {
        const id = await createTask(call);
        expect((await call("claim_next_task", { task_id: id })).data.repository.root).toBe(repoA);
      });
    }
  });

  it("never names a repository in a global config, keeps other servers, and says what is missing", () => {
    const configPath = path.join(home, ".cursor", "mcp.json");
    mkdirSync(path.dirname(configPath), { recursive: true });
    writeFileSync(configPath, JSON.stringify({ mcpServers: { other: { command: "echo" } } }));
    const result = cli(repoA, ["connect", "--vault", vault, "--repo", repoA, "--ide", "cursor", "--scope", "both"]);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stderr).toContain("hivemd bind");
    const { mcpServers } = JSON.parse(readFileSync(configPath, "utf8"));
    expect(mcpServers).toEqual({
      other: { command: "echo" },
      hivemd: { command: "npx", args: ["-y", "hivemd@latest", "--vault", vault] },
    });
  });

  it("writes nothing for a project the vault does not belong to", () => {
    cli(repoA, ["bind", "--vault", vault]);
    const result = cli(repoB, ["connect", "--vault", vault, "--scope", "project", "--ide", "claude-code"]);
    expect(result.status).toBe(1);
    expect(existsSync(path.join(repoB, ".mcp.json"))).toBe(false);
    expect(cli(repoB, ["print-mcp", "--vault", vault, "--repo", repoB]).status).toBe(1);
  });

  it("prints a config with the repository when one is chosen", () => {
    const printed = cli(repoA, ["print-mcp", "--vault", vault, "--repo", "."]);
    expect(JSON.parse(printed.stdout).mcpServers.hivemd.args.slice(-2)).toEqual(["--repo", repoA]);
  });
});

describe("review and shared servers", () => {
  it("completes a reviewed task only with a commit from its repository, not because a PR merged", async () => {
    await withServer({ cwd: daemon, args: ["--vault", vault, "--repo", repoA] }, async (call) => {
      const id = await createTask(call);
      await call("claim_next_task", { task_id: id });
      await call("handoff_task", { task_id: id, notes: "PR merged", target_status: "review" });
      const missing = await call("complete_task", { task_id: id, evidence: { notes: "PR merged", test_output: TESTS } });
      expect(missing).toMatchObject({ error: true, data: { error: "EvidenceGateError" } });
      expect((await call("get_task", { task_id: id })).data.task.status).toBe("review");
      const done = await call("complete_task", {
        task_id: id, evidence: { git_commit: { commitSha: git(repoA, "rev-parse", "HEAD") }, test_output: TESTS },
      });
      expect(done.data.task.status).toBe("done");
    });
  });

  it("verifies checkpoints against the vault's GitHub repository and reports a missing published branch", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      expect(url).toContain("api.github.com/repos/example/project-a/");
      return Response.json({ commit: { sha: git(repoA, "rev-parse", "HEAD") } });
    });
    vi.stubGlobal("fetch", fetchMock);
    const service = new HivemdService({
      vaultPath: vault, repoRoot: repoA, skipRemoteModelSync: true, repositoryRegistryPath: path.join(home, "none.json"),
    });
    await service.initialize();
    try {
      const { task } = await service.createTask({ title: "Remote", objective: "Check" });
      const claim = await service.claimNextTask({ taskId: task.id, currentModel: "auto" });
      const report = (git: object) => service.reportProgress({
        task_id: task.id, claimed_at: claim.task!.claimedAt!.toISOString(), stage: "review", summary: "s", next_step: "n", git,
      });
      const commit_sha = git(repoA, "rev-parse", "HEAD");
      const incomplete = await report({ commit_sha });
      expect(await service.verifyRemoteCommit(task.id, incomplete.id)).toEqual({ status: "checkpoint_incomplete" });
      expect(fetchMock).not.toHaveBeenCalled();
      const complete = await report({ commit_sha, published_branch: "main" });
      expect(await service.verifyRemoteCommit(task.id, complete.id)).toMatchObject({ status: "verified", repository: "example/project-a" });
    } finally {
      await service.close();
      vi.unstubAllGlobals();
    }
  });

  it("lets a hosted server without a checkout hand out tasks but not accept unverified commits", async () => {
    const service = new HivemdService({
      vaultPath: vault, allowClaimsWithoutRepository: true, skipRemoteModelSync: true,
      repositoryRegistryPath: path.join(home, "none.json"),
    });
    await service.initialize();
    try {
      const { task } = await service.createTask({ title: "Hosted", objective: "Open a PR" });
      expect((await service.claimNextTask({ taskId: task.id, currentModel: "auto" })).claimed).toBe(true);
      await expect(service.completeTask({
        taskId: task.id, evidence: { git_commit: { commitSha: git(repoA, "rev-parse", "HEAD") }, test_output: TESTS },
      })).rejects.toThrow("Evidence Gate failed");
      expect((await service.getTask(task.id)).task.status).toBe("claimed");
    } finally {
      await service.close();
    }
  });
});
