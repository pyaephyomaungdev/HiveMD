# Which repository a vault works on

**One vault belongs to one Git repository.** Task IDs, `scope` path locks, task worktrees and commit evidence all refer to it. For several projects, give each one its own vault.

HiveMD needs this for commit evidence, worktrees, local diffs, checkpoints and resuming. An agent only reaches the vault of the project it has open, so one project's notes and tasks never show up in another.

## Set it up

| Your vault | What to do |
| :--- | :--- |
| `<project>/.hivemd/vault` (what `init` creates) | Nothing. It belongs to that project. |
| Anywhere else, such as `~/.hivemd/vault` | Run `hivemd bind` once on each computer |
| Several projects | One vault per project |

```bash
cd ~/code/my-project
hivemd bind --vault ~/.hivemd/vault
```

`bind` saves the choice in `~/.hivemd/repositories.json`, outside the vault, so a vault you share cannot point HiveMD at a folder on someone else's computer. Servers that are already running use it from their next call. Replacing an existing choice needs `--force`.

Global configs (`~/.cursor/mcp.json` and similar) serve every project. The vault they name is only opened in its own project; in other projects the server opens the vault that belongs there. So one global config and one `bind` per vault is enough for most clients.

A project config is needed only for [clients that do not say which project is open](#clients), or when a project has two vaults:

```bash
cd ~/code/my-project
hivemd connect --scope project --vault ~/vaults/my-project
```

It names the vault and the repository with paths on your computer, so keep it out of Git, for example in `.git/info/exclude`. If the file is already tracked by Git, `connect` writes an entry without paths instead (`npx -y hivemd@latest`), and refuses to write a token. Add `--portable` to get that entry for a new file you want to share.

To make a shared vault check every teammate's checkout, name the repository in `.hivemark/config.yaml`. Any remote of the checkout may match, so forks work:

```yaml
repository: owner/name        # or gitlab.example.com/group/name
```

## How the vault is chosen

This happens before a vault is opened, and again on every call. It covers reading and listing as well as claiming.

1. **Which repository is open?**
   - `--repo` or `HIVEMD_REPO_ROOT`, set by you.
   - Otherwise the folders the client reports as [MCP roots](https://modelcontextprotocol.io/specification/2025-06-18/client/roots).
   - Otherwise, for clients without roots, the folder the server was started in.
2. **Which vault belongs to it?** The one named with `--vault` if it belongs there: registered for it, inside it, or naming it in `config.yaml`. Otherwise the only vault that is registered for it with `hivemd bind` or is at its `.hivemd/vault`.

Linked worktrees count as their repository, wherever they are. New task worktrees go under the main checkout and branch from the worktree the agent started in. A second clone counts too when its `origin` is the same.

No MCP tool accepts a repository or vault path, so an agent cannot choose one. This prevents mix-ups between projects. It is not a sandbox: an agent that can run commands as you can still read your files.

## When something does not match

`RepositoryBindingError` means HiveMD stopped before opening or changing anything. No tool returns data, and nothing is registered or created for you.

| Message | What to do |
| :--- | :--- |
| No HiveMD vault belongs to … | In that project, run `hivemd init` for a new vault, or `hivemd bind --vault <path> --repo .` for an existing one |
| HiveMD cannot tell which project is open | Open a project folder. If the client never says, see [Clients](#clients) |
| More than one repository is open | Open one project, or use a project config |
| More than one vault belongs to … | Name one with `--vault` in the project config |
| This server is set up for … | A config with `--repo` is being used in another project. Give that project its own |
| … was registered as … but its origin is now … | Check the folder, then run `hivemd bind --force` |

A merged pull request does not complete a task by itself. The commit must exist in the vault's repository and the required test result must be supplied.

### Vaults that have no repository

For notes and tasks that never need a commit, add `--no-repo` next to `--vault` in the MCP config. The vault then opens from any project, so do not keep one project's private notes in it. HiveMD refuses the flag for a vault that belongs to a repository.

## Clients

Checked on macOS in December 2026. "Checked" means the real client, with one global config, reached the right vault in two projects and an outside worktree, and was refused in a third project. It does not mean a full agent session was tested.

| Client | Says which project is open | Global config works |
| :--- | :--- | :--- |
| Claude Code 2.1.81 | Yes, with roots | Checked |
| OpenCode 2.4.4 | Yes, with roots | Checked |
| Codex 0.180 | Yes, by the folder of the thread | Checked |
| Cursor CLI 2026.11.22 | Yes, by the folder | Checked |
| Gemini CLI 0.66 | Yes, by the folder | Only the folder was checked, with `gemini mcp list` |
| Cursor editor | Not checked | Not checked |
| ZCode 0.18 | Not checked | Not checked. If a server has the same name in both, the user config wins over the project's |
| Grok agent host | No. Starts servers in its own folder | No |
| Antigravity | No. Starts servers in `/`; its use of roots was not checked | No |

- **Codex** ignores `.codex/config.toml` until you trust the project. You do not need to for HiveMD: the global config already finds the vault.
- **Gemini CLI** starts no MCP server in a folder you have not trusted.
- **Clients that say nothing** are refused, because they could be in any project. If you use such a client for one project only, add `--repo <project>` to its config. Every session of that client then uses that project's vault. HiveMD can refuse a session it can see is elsewhere, but it cannot see this for a client that says nothing.

## Servers without a checkout

The Cloudflare Worker and the Docker image have no local repository. Agents can claim there, work on their own computer and submit a pull request. The Worker checks the shape of commit evidence but cannot look the commit up. The Docker server refuses commit evidence unless `HIVEMD_REPO_ROOT` points at a mounted checkout. Remote branch checks use `HIVEMD_GITHUB_REPOSITORY`, and `HIVEMD_GITHUB_TOKEN` is only ever sent for that repository.

Servers reached by URL (`--http`, `hivemd web`, Docker and the Worker) serve the one vault they were started with to every client you give the address and token to. They cannot see which project is open.

## Upgrading from 0.3.0

Up to 0.3.0 a global config opened the vault it names in every project. Clients that run `hivemd@latest` get the new behaviour the next time they start a server, so prepare first:

1. **List your vaults and give each project its own.** Tasks of different projects in one vault cannot be split automatically.
2. **Register each vault outside its project.** The command is not in 0.3.0, so run it with the new version: `npx -y hivemd@latest bind --vault <path> --repo <project>`. It changes nothing in the vault.
3. **ZCode:** run `npx -y hivemd@latest connect --ide zcode --vault <path>`. Earlier versions wrote `.zcode/mcp.json`, which ZCode does not read. The entry is moved to the right file, and both files are backed up as `.bak`.
4. **Grok, Antigravity and other clients that do not say which project is open:** decide on one project and add `--repo`, or leave them refused.
5. **Start a new session** in each client. Sessions that are already running keep the old version and the old behaviour.
6. **Check:** ask the agent to list its HiveMD tasks in two projects. Each must show its own.

**Going back:** set `hivemd@0.3.0` in the MCP config. Vaults, tasks and evidence are the same in both versions, and 0.3.0 ignores the registrations.
