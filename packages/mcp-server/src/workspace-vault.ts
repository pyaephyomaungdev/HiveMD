import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { RootsListChangedNotificationSchema } from "@modelcontextprotocol/sdk/types.js";
import { loadHivemdConfig } from "@hivemd/core";
import {
  RepositoryBindingError,
  type GitCheckout,
  type RepositoryBinding,
  inspectCheckout,
  readRegisteredVaults,
  resolveRepositoryBinding,
  sameRepository,
} from "./repo-binding.js";

/** The vault one MCP client may use, and the checkout it works in. */
export interface WorkspaceVault {
  vaultPath: string;
  /** Unset only for `--no-repo`. */
  repoRoot?: string;
  repository?: string;
}

export interface SelectWorkspaceVaultInput {
  /** `--vault` or HIVEMD_VAULT_PATH, when set. */
  vaultPath?: string;
  /** `--repo` or HIVEMD_REPO_ROOT. */
  repoRoot?: string;
  /** `--no-repo`: the operator says this vault belongs to no repository. */
  withoutRepository?: boolean;
  /** Folders the client reported as MCP roots. Undefined when it does not support roots. */
  roots?: string[];
  cwd?: string;
  homeDir?: string;
  registryPath?: string;
}

const SETUP = "See https://github.com/pyaephyomaungdev/HiveMD/blob/main/docs/REPOSITORIES.md";

/**
 * Chooses the vault of the workspace the client has open.
 *
 * One user-level MCP config serves every project, so the vault it names is
 * used only when it belongs to the open repository. Otherwise the vault
 * registered for that repository is used. With no single answer this throws,
 * before any vault is opened, so that not even reads reach another project.
 * Messages never name other projects.
 */
export async function selectWorkspaceVault(input: SelectWorkspaceVaultInput): Promise<WorkspaceVault> {
  const cwd = input.cwd ?? process.cwd();
  const location = { homeDir: input.homeDir, registryPath: input.registryPath };
  const bindingFor = async (vaultPath: string, checkout?: GitCheckout): Promise<RepositoryBinding> =>
    resolveRepositoryBinding({
      ...location,
      vaultPath,
      explicitRoot: checkout?.checkout,
      cwd: checkout?.checkout ?? path.parse(vaultPath).root,
      declared: existsSync(vaultPath) ? (await loadHivemdConfig(vaultPath)).repository : undefined,
    });

  if (input.withoutRepository) {
    if (!input.vaultPath) throw new RepositoryBindingError("--no-repo needs --vault.");
    const binding = await bindingFor(input.vaultPath);
    if (binding.status !== "unbound" || binding.declared) {
      throw new RepositoryBindingError("This vault belongs to a repository, so it cannot be opened with --no-repo.");
    }
    return { vaultPath: input.vaultPath };
  }

  const open: GitCheckout[] = [];
  for (const checkout of await Promise.all((input.roots ?? [cwd]).map(inspectCheckout))) {
    if (checkout && !open.some((known) => sameRepository(known, checkout))) open.push(checkout);
  }

  /** Vaults of this checkout that are not named by the config. */
  const ownVaults = async (checkout: GitCheckout): Promise<string[]> => {
    const registered = (await readRegisteredVaults(location))
      .filter((entry) => entry.root === checkout.root || (entry.repository !== null && entry.repository === checkout.origin))
      .map((entry) => entry.vaultPath);
    const inside = path.join(checkout.root, ".hivemd", "vault");
    const found: string[] = [];
    for (const vaultPath of new Set([...registered, ...(existsSync(inside) ? [inside] : [])])) {
      const binding = await bindingFor(vaultPath, checkout);
      // A mismatch is another project's vault: skip it, and do not name it.
      if (binding.status === "refused" && !binding.mismatch) throw new RepositoryBindingError(binding.reason);
      if (binding.status === "bound" && binding.vaultOwned) found.push(vaultPath);
    }
    return found;
  };

  if (input.repoRoot) {
    const selected = await inspectCheckout(input.repoRoot);
    if (!selected) throw new RepositoryBindingError(`The selected repository is not a Git checkout: ${input.repoRoot}`);
    // Hosts start servers in odd folders, so an unidentified working directory
    // is fine. A client that has another project open is not.
    const others = open.filter((checkout) => !sameRepository(checkout, selected));
    const mismatch = input.roots
      ? open.length > 0 && others.length === open.length
      : others.length > 0 && (others[0]!.origin !== undefined || (await ownVaults(others[0]!)).length > 0);
    if (mismatch) {
      throw new RepositoryBindingError(
        `This server is set up for ${selected.checkout}, but the open workspace is a different repository (${name(others[0]!)}). Give that workspace its own HiveMD config. ${SETUP}`
      );
    }
    const vaultPath = input.vaultPath ?? (await onlyVault(selected));
    const binding = await bindingFor(vaultPath, selected);
    if (binding.status !== "bound") {
      throw new RepositoryBindingError(
        binding.status === "refused" && binding.mismatch
          ? `The vault in this HiveMD config belongs to a different repository than ${name(selected)}. Use a separate vault for each repository. ${SETUP}`
          : binding.reason
      );
    }
    return { vaultPath, repoRoot: selected.checkout, repository: binding.repository };
  }

  if (open.length === 0) {
    throw new RepositoryBindingError(
      `HiveMD cannot tell which project is open: ${
        input.roots ? "the client reported no Git workspace" : `the server was started in ${cwd}, which is not in a Git repository`
      }. Open a project folder, or add --repo with the project's path to this client's HiveMD config. ${SETUP}`
    );
  }
  if (open.length > 1) {
    throw new RepositoryBindingError(
      `More than one repository is open (${open.map(name).join(", ")}). Open one project, or add --repo with the project's path to its HiveMD config. ${SETUP}`
    );
  }

  const workspace = open[0]!;
  let vaultPath: string | undefined;
  if (input.vaultPath) {
    const named = await bindingFor(input.vaultPath, workspace);
    if (named.status === "bound" && named.vaultOwned) vaultPath = input.vaultPath;
  }
  vaultPath ??= await onlyVault(workspace);
  const binding = await bindingFor(vaultPath, workspace);
  return {
    vaultPath,
    repoRoot: workspace.checkout,
    repository: binding.status === "bound" ? binding.repository : undefined,
  };

  async function onlyVault(checkout: GitCheckout): Promise<string> {
    const vaults = await ownVaults(checkout);
    if (vaults.length === 1) return vaults[0]!;
    if (vaults.length > 1) {
      throw new RepositoryBindingError(
        `More than one vault belongs to ${name(checkout)}: ${vaults.join(", ")}. Name one with --vault in this project's HiveMD config. ${SETUP}`
      );
    }
    throw new RepositoryBindingError(
      `No HiveMD vault belongs to ${name(checkout)}. The user can create one with "hivemd init" in the project folder, or run "hivemd bind --vault <its vault> --repo ." there for a vault that already exists. ${SETUP}`
    );
  }
}

function name(checkout: GitCheckout): string {
  return checkout.origin ?? checkout.checkout;
}

/**
 * Reads MCP roots from the connected client. Only clients that advertise the
 * capability are asked: some others answer with an empty list regardless.
 */
export function clientRoots(getServer: () => McpServer): () => Promise<string[] | undefined> {
  let cached: Promise<string[]> | undefined;
  let subscribed = false;
  return async () => {
    const { server } = getServer();
    const capability = server.getClientCapabilities()?.roots;
    if (!capability) return undefined;
    if (!subscribed) {
      subscribed = true;
      server.setNotificationHandler(RootsListChangedNotificationSchema, () => {
        cached = undefined;
      });
    }
    // Without change notifications the answer can go stale, so ask every time.
    if (cached && capability.listChanged) return cached;
    const request = server.listRoots(undefined, { timeout: 5_000 }).then(
      ({ roots }) => roots.flatMap(({ uri }) => {
        try {
          return [fileURLToPath(uri)];
        } catch {
          return [];
        }
      }),
      (error: unknown) => {
        if (cached === request) cached = undefined;
        throw new RepositoryBindingError(
          `The client did not say which workspace is open: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    );
    cached = request;
    return request;
  };
}
