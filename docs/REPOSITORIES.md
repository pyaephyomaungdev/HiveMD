# Which repository a vault works on

**One vault belongs to one Git repository.** Task IDs, `scope` path locks, task worktrees and commit evidence all refer to it. For several projects, give each one its own vault.

HiveMD needs this for commit evidence, worktrees, local diffs, checkpoints and resuming. It does not guess from the folder the server happens to start in, because some MCP hosts start servers in an unrelated folder.

## Set it up

| Your vault | What to do |
| :--- | :--- |
| `<project>/.hivemd/vault` (what `init` creates) | Nothing. It belongs to that project. |
| Anywhere else, such as `~/.hivemd/vault` | Run `hivemd bind` once on each computer |
| Several projects | One vault per project, connected with a project config |

```bash
cd ~/code/my-project
hivemd bind --vault ~/.hivemd/vault
```

`bind` saves the choice in `~/.hivemd/repositories.json`, outside the vault, so a vault you share cannot point HiveMD at a folder on someone else's computer. Servers that are already running use it from their next call. Replacing an existing choice needs `--force`.

To connect one project with its own config file, which names both the vault and the repository:

```bash
cd ~/code/my-project
hivemd connect --scope project --vault ~/vaults/my-project
```

Global configs (`~/.cursor/mcp.json` and similar) serve every project, so HiveMD never writes a repository into them.

To make a shared vault check every teammate's checkout, name the repository in `.hivemark/config.yaml`. Any remote of the checkout may match, so forks work:

```yaml
repository: owner/name        # or gitlab.example.com/group/name
```

## How it is chosen

1. `--repo` or `HIVEMD_REPO_ROOT`, set by you. It must agree with the vault's registered or declared repository.
2. The repository registered with `hivemd bind`.
3. The project that contains the vault.
4. The working directory, only if `repository` is set in `config.yaml` and matches.

Linked worktrees of one repository count as that repository, wherever they are. New task worktrees go under the main checkout and branch from the worktree the agent started in. A second clone counts too when its `origin` is the same.

No MCP tool accepts a repository path, so an agent cannot choose one.

## When something does not match

`RepositoryBindingError` means HiveMD stopped before changing anything. The message says which repositories were involved.

| Situation | Result |
| :--- | :--- |
| No repository is known | Tasks that need a commit cannot be claimed or completed. Tasks without commit evidence still work. |
| The server was started for a different repository | Claims, checkpoints, resume and completion are refused |
| The vault names no repository and the task was claimed in another one | That task is refused or skipped. Other tasks still work. |
| The registered folder moved or its `origin` changed | Everything above is refused until you run `hivemd bind --force` |

A merged pull request does not complete a task by itself. The commit must exist in the vault's repository and the required test result must be supplied.

## Servers without a checkout

The Cloudflare Worker and the Docker image have no local repository. Agents can claim there, work on their own computer and submit a pull request. The Worker checks the shape of commit evidence but cannot look the commit up. The Docker server refuses commit evidence unless `HIVEMD_REPO_ROOT` points at a mounted checkout. Remote branch checks use `HIVEMD_GITHUB_REPOSITORY`, and `HIVEMD_GITHUB_TOKEN` is only ever sent for that repository.
