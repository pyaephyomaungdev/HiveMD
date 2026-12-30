import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { ListRootsRequestSchema } from "@modelcontextprotocol/sdk/types.js";

// These run the built command line, the way an MCP host starts it.
const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist/cli.js");
export const TESTS = { command: "pnpm test", exitCode: 0, summary: "3 passed" };


export function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", ["-c", "user.name=Agent", "-c", "user.email=agent@hivemd.test", ...args], {
    cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

export function commit(cwd: string, file: string): string {
  writeFileSync(path.join(cwd, file), `${file}\n`);
  git(cwd, "add", file);
  git(cwd, "commit", "-q", "-m", `add ${file}`);
  return git(cwd, "rev-parse", "HEAD");
}

export function makeRepo(name: string, origin?: string): string {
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

export function cli(cwd: string, args: string[], extra?: Record<string, string>) {
  return spawnSync(process.execPath, [CLI, ...args], { cwd, env: childEnv(extra), encoding: "utf8" });
}

export type Call = (name: string, args?: Record<string, unknown>) => Promise<{ error: boolean; data: any }>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** `args` is everything after `npx -y hivemd@latest`. */
export async function withServer<T>(
  options: {
    cwd: string;
    args?: string[];
    env?: Record<string, string>;
    /** Folders the client reports. Leave out for a client without roots support. */
    roots?: () => string[];
    onClient?: (client: Client) => void;
  },
  use: (call: Call) => Promise<T>
): Promise<T> {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [CLI, ...(options.args ?? ["--vault", vault]), "--no-watch"],
    cwd: options.cwd,
    env: childEnv(options.env),
    stderr: "ignore",
  });
  const client = new Client(
    { name: "repo-binding-test", version: "1.0.0" },
    options.roots ? { capabilities: { roots: { listChanged: true } } } : undefined
  );
  if (options.roots) {
    const roots = options.roots;
    client.setRequestHandler(ListRootsRequestSchema, () => ({
      roots: roots().map((folder) => ({ uri: pathToFileURL(folder).href })),
    }));
  }
  options.onClient?.(client);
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

export async function createTask(call: Call, extra: Record<string, unknown> = {}): Promise<string> {
  return (await call("create_task", { title: "Task", objective: "Do it", ...extra })).data.task.id;
}

export const vaultFiles = (id: string) => readFileSync(path.join(vault, "tasks", `${id}.md`), "utf8");

export let temp = "";
export let home = "";
export let vault = "";
export let daemon = "";
export let repoA = "";
export let repoB = "";

/** Two projects, an unrelated daemon folder and a shared vault that belongs to none of them. */
export function setUpProjects(): void {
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
}

export function tearDownProjects(): void {
  rmSync(temp, { recursive: true, force: true });
}
