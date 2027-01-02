import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { normalizeRepositoryName } from "@hivemd/core";
import { z } from "zod";

const run = promisify(execFile);

/** A checkout on this machine. Linked worktrees share `commonDir` and `root`. */
export interface GitCheckout {
  /** Top level of the checkout that was selected. */
  checkout: string;
  /** Main worktree of the same repository, where task worktrees are kept. */
  root: string;
  commonDir: string;
  /** Normalized `origin`, when it has a portable identity. */
  origin?: string;
  remotes: string[];
}

export type RepositoryBinding =
  | (GitCheckout & {
      status: "bound";
      source: "explicit" | "registered" | "vault" | "cwd";
      /** Portable name: the one declared for the vault, otherwise `origin`. */
      repository?: string;
      /** The vault itself names this repository, not only this process. */
      vaultOwned: boolean;
    })
  /** No repository is known. Operations that need Git must stop. */
  | { status: "unbound"; reason: string; declared?: string }
  /** The selected repository is not the vault's repository. */
  | { status: "refused"; reason: string; mismatch?: true };

export class RepositoryBindingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RepositoryBindingError";
  }
}

const RegistrySchema = z.object({
  version: z.literal(1),
  vaults: z.record(
    z.string(),
    z.object({ root: z.string().min(1), repository: z.string().nullable() })
  ),
});
type Registry = z.infer<typeof RegistrySchema>;

/** Per-user file, outside every vault so that shared vault files cannot set local paths. */
export function defaultRegistryPath(homeDir = os.homedir()): string {
  return path.join(homeDir, ".hivemd", "repositories.json");
}

/**
 * Git hooks and some hosts export these. They would silently replace the
 * directory each Git command is given.
 */
export function clearGitLocationEnv(): void {
  for (const name of ["GIT_DIR", "GIT_WORK_TREE", "GIT_COMMON_DIR", "GIT_INDEX_FILE", "GIT_OBJECT_DIRECTORY", "GIT_NAMESPACE", "GIT_PREFIX"]) {
    delete process.env[name];
  }
}

function canonical(target: string): string {
  try {
    return realpathSync(target);
  } catch {
    return path.resolve(target);
  }
}

async function git(cwd: string, args: string[]): Promise<string | undefined> {
  try {
    const { stdout } = await run("git", args, { cwd, timeout: 5_000, maxBuffer: 1024 * 1024 });
    return stdout.trim();
  } catch {
    return undefined;
  }
}

/** Reads a checkout, or returns undefined when `dir` is not inside a Git work tree. */
export async function inspectCheckout(dir: string): Promise<GitCheckout | undefined> {
  const [topLevel, commonDirRaw] = await Promise.all([
    git(dir, ["rev-parse", "--show-toplevel"]),
    git(dir, ["rev-parse", "--path-format=absolute", "--git-common-dir"]),
  ]);
  if (!topLevel || !commonDirRaw) return undefined;

  const commonDir = canonical(commonDirRaw);
  // Keep the caller's spelling of a path that only differs by a symlink.
  const checkout = canonical(dir) === canonical(topLevel) ? path.resolve(dir) : path.resolve(topLevel);
  let root = checkout;
  if (path.basename(commonDir) === ".git") {
    const main = path.dirname(commonDir);
    if (canonical(checkout) !== main) {
      const mainTopLevel = await git(main, ["rev-parse", "--show-toplevel"]);
      if (mainTopLevel && canonical(mainTopLevel) === main) root = main;
    }
  }

  const remotes: string[] = [];
  let origin: string | undefined;
  const urls = await git(checkout, ["config", "--get-regexp", "^remote\\..*\\.url$"]);
  for (const line of urls?.split(/\r?\n/) ?? []) {
    const separator = line.indexOf(" ");
    const name = normalizeRepositoryName(line.slice(separator + 1));
    if (!name) continue;
    remotes.push(name);
    if (line.slice(0, separator) === "remote.origin.url") origin ??= name;
  }
  return { checkout, root, commonDir, origin, remotes };
}

/** HEAD of the selected checkout, which can differ from HEAD of the main worktree. */
export async function readCheckoutHead(checkout: string): Promise<string | undefined> {
  return (await git(checkout, ["rev-parse", "--verify", "--quiet", "HEAD^{commit}"])) || undefined;
}

export function sameRepository(a: GitCheckout, b: GitCheckout): boolean {
  return a.commonDir === b.commonDir || (a.origin !== undefined && a.origin === b.origin);
}

async function readRegistry(registryPath: string): Promise<Registry> {
  let raw: string;
  try {
    raw = await readFile(registryPath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { version: 1, vaults: {} };
    throw error;
  }
  return RegistrySchema.parse(JSON.parse(raw));
}

/** Vaults registered on this machine with `hivemd bind`. */
export async function readRegisteredVaults(input: { homeDir?: string; registryPath?: string }): Promise<
  Array<{ vaultPath: string; root: string; repository: string | null }>
> {
  const registryPath = input.registryPath ?? defaultRegistryPath(input.homeDir);
  try {
    const { vaults } = await readRegistry(registryPath);
    return Object.entries(vaults).map(([vaultPath, entry]) => ({ vaultPath, ...entry, root: canonical(entry.root) }));
  } catch (error) {
    throw new RepositoryBindingError(
      `Could not read ${registryPath}: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

function quote(value: string): string {
  return /^[\w./:@~-]+$/.test(value) ? value : `'${value.replace(/'/g, `'\\''`)}'`;
}

function bindHint(vaultPath: string, force = false): string {
  return `From the project folder, run: hivemd bind --vault ${quote(vaultPath)} --repo .${force ? " --force" : ""}`;
}

function describe(checkout: GitCheckout): string {
  return checkout.origin ? `${checkout.origin} (${checkout.checkout})` : checkout.checkout;
}

export interface ResolveRepositoryInput {
  vaultPath: string;
  /** `--repo` or HIVEMD_REPO_ROOT. Never a value supplied by an agent. */
  explicitRoot?: string;
  /** `repository` in the vault's config.yaml. */
  declared?: string;
  cwd?: string;
  homeDir?: string;
  registryPath?: string;
}

/**
 * Selects the one repository a vault works on.
 *
 * An explicit root wins but must agree with what the vault is known to belong
 * to. Without one, the registered root is used, then the project that contains
 * the vault. The working directory alone is never enough, because MCP hosts
 * start servers in unrelated folders. It only counts when its identity matches.
 */
export async function resolveRepositoryBinding(input: ResolveRepositoryInput): Promise<RepositoryBinding> {
  const vaultPath = canonical(input.vaultPath);
  const homeDir = canonical(input.homeDir ?? os.homedir());
  const registryPath = input.registryPath ?? defaultRegistryPath(homeDir);
  const declared = normalizeRepositoryName(input.declared);

  let registration: Registry["vaults"][string] | undefined;
  try {
    registration = (await readRegistry(registryPath)).vaults[vaultPath];
  } catch (error) {
    return {
      status: "refused",
      reason: `Could not read ${registryPath}: ${error instanceof Error ? error.message : String(error)}`,
    };
  }

  const matchesDeclared = (checkout: GitCheckout) => !declared || checkout.remotes.includes(declared);
  const bound = (
    selected: GitCheckout,
    source: "explicit" | "registered" | "vault" | "cwd",
    vaultOwned: boolean
  ): RepositoryBinding => ({
    ...selected, status: "bound", source, vaultOwned, repository: declared ?? selected.origin,
  });

  const [registered, fromCwd, aroundVault] = await Promise.all([
    registration ? inspectCheckout(registration.root) : undefined,
    inspectCheckout(input.cwd ?? process.cwd()),
    inspectCheckout(vaultPath),
  ]);

  if (registration) {
    if (!registered) {
      return {
        status: "refused",
        reason: `The repository registered for this vault is missing or is not a Git checkout: ${registration.root}. ${bindHint(vaultPath, true)}`,
      };
    }
    if (registration.repository && registered.origin !== registration.repository) {
      return {
        status: "refused",
        reason: `${registration.root} was registered as ${registration.repository} but its origin is now ${registered.origin ?? "not set"}. ${bindHint(vaultPath, true)}`,
      };
    }
    if (!matchesDeclared(registered)) {
      return {
        status: "refused",
        reason: `This vault's config.yaml names ${declared}, but ${registration.root} has no such remote. ${bindHint(vaultPath, true)}`,
      };
    }
  }

  // <repo>/.hivemd/vault belongs to that repo. Other vaults inside a repo do
  // too when the server was started in it. A dotfiles repo in the home folder
  // or a vault with its own Git history says nothing about the code repo.
  const usable = aroundVault &&
    canonical(aroundVault.checkout) !== homeDir &&
    canonical(aroundVault.checkout) !== vaultPath &&
    matchesDeclared(aroundVault);
  const conventional = usable && path.join(canonical(aroundVault.checkout), ".hivemd", "vault") === vaultPath;
  const owner = usable && (conventional || fromCwd?.commonDir === aroundVault.commonDir) ? aroundVault : undefined;

  if (input.explicitRoot) {
    const selected = await inspectCheckout(input.explicitRoot);
    if (!selected) {
      return { status: "unbound", reason: `The selected repository is not a Git checkout: ${path.resolve(input.explicitRoot)}` };
    }
    if (registered && !sameRepository(selected, registered)) {
      return {
        status: "refused",
        mismatch: true,
        reason: `This vault belongs to ${describe(registered)}, but the server was started for ${describe(selected)}. Use a separate vault for each repository.`,
      };
    }
    if (!matchesDeclared(selected)) {
      return {
        status: "refused",
        mismatch: true,
        reason: `This vault belongs to ${declared}, but the server was started for ${describe(selected)}. Use a separate vault for each repository.`,
      };
    }
    if (!registered && !declared && conventional && !sameRepository(selected, aroundVault)) {
      return {
        status: "refused",
        mismatch: true,
        reason: `This vault is inside ${describe(aroundVault)}, but the server was started for ${describe(selected)}. Use a separate vault for each repository.`,
      };
    }
    return bound(selected, "explicit", Boolean(registered || declared || conventional || (owner && sameRepository(selected, owner))));
  }

  const known = registered ?? owner;
  if (known) {
    // Same repository, but the agent may have started in a linked worktree.
    const selected = fromCwd?.commonDir === known.commonDir ? fromCwd : known;
    return bound(selected, registered ? "registered" : "vault", true);
  }
  if (declared) {
    if (fromCwd && matchesDeclared(fromCwd)) return bound(fromCwd, "cwd", true);
    return {
      status: "unbound",
      declared,
      reason: `This vault belongs to ${declared}, but no checkout of it is registered on this machine. ${bindHint(vaultPath)}`,
    };
  }
  return {
    status: "unbound",
    reason: `No Git repository is set for this vault, and the server's working directory is not used as a guess. ${bindHint(vaultPath)}`,
  };
}

/** Registers the repository of a vault for this user on this machine. */
export async function bindRepository(input: {
  vaultPath: string;
  repoRoot: string;
  declared?: string;
  force?: boolean;
  homeDir?: string;
  registryPath?: string;
}): Promise<{ vaultPath: string; root: string; repository: string | null; registryPath: string }> {
  const vaultPath = canonical(input.vaultPath);
  const registryPath = input.registryPath ?? defaultRegistryPath(input.homeDir);
  const selected = await inspectCheckout(input.repoRoot);
  if (!selected) {
    throw new RepositoryBindingError(`Not a Git checkout: ${path.resolve(input.repoRoot)}`);
  }
  const declared = normalizeRepositoryName(input.declared);
  if (declared && !selected.remotes.includes(declared)) {
    throw new RepositoryBindingError(
      `This vault's config.yaml names ${declared}, but ${describe(selected)} has no such remote.`
    );
  }

  const registry = await readRegistry(registryPath);
  const current = registry.vaults[vaultPath];
  if (current && !input.force) {
    const existing = await inspectCheckout(current.root);
    if (!existing || !sameRepository(existing, selected)) {
      throw new RepositoryBindingError(
        `This vault is already registered to ${current.repository ?? current.root}. Use a separate vault for each repository, or pass --force to replace it.`
      );
    }
  }

  const entry = { root: canonical(selected.root), repository: selected.origin ?? null };
  registry.vaults[vaultPath] = entry;
  await mkdir(path.dirname(registryPath), { recursive: true });
  const tmpPath = `${registryPath}.tmp-${process.pid}-${Date.now()}`;
  await writeFile(tmpPath, `${JSON.stringify(registry, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  await rename(tmpPath, registryPath);
  return { vaultPath, ...entry, registryPath };
}

/** Which repository a task was claimed in. The local path is stored as a hash. */
export interface TaskRepositoryRecord {
  repository?: string;
  checkout: string;
}

export function taskRepositoryRecord(binding: GitCheckout & { repository?: string }): TaskRepositoryRecord {
  return {
    ...(binding.repository ? { repository: binding.repository } : {}),
    checkout: `local:${createHash("sha256").update(binding.commonDir).digest("hex").slice(0, 16)}`,
  };
}

export function matchesTaskRepository(
  binding: GitCheckout & { repository?: string },
  payload: Record<string, unknown>
): boolean {
  const { repository, checkout } = payload;
  if (checkout === taskRepositoryRecord(binding).checkout) return true;
  return typeof repository === "string" && (repository === binding.repository || repository === binding.origin);
}
