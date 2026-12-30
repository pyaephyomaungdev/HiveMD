# Parallel agents on one repository

A vault works on one repository; see [Which repository a vault works on](REPOSITORIES.md).

Task locks stop two agents from taking the **same task**; path locks and worktrees stop them from editing the **same files**.

## Path locks (`scope`)

List the files or folders a task will change, in its frontmatter, the `create_task` tool, or the Dashboard's *Create Task* dialog:

```yaml
---
id: TASK-051
title: Redesign login form
scope:
  - apps/web/src/pages/LoginPage.tsx
  - apps/web/src/i18n/**
---
```

While TASK-051 is `claimed` or `in_progress`, `claim_next_task` skips any other task whose scope overlaps (for example `apps/web/src/i18n/my.json`) and reports why in `scopeConflicts`. Patterns are repo-relative: a plain path covers a file or a whole folder, `*` matches within one segment, `**` matches any depth. Tasks without a `scope` are never blocked. Two agents racing for overlapping tasks are resolved deterministically: the later claim backs off. Locks hold on SQLite, Postgres and Cloudflare D1 alike.

On `complete_task`, files the evidence commit changed outside the scope are reported in `outOfScopeFiles` and flagged in `## Evidence` (a warning, not a block).

## Worktrees

Turn them on for every claim in the vault config, `.hivemd/vault/.hivemark/config.yaml`:

```yaml
use_worktrees: true
```

or per claim with `claim_next_task({ worktree: true })`. The result includes `worktree.path` (`.hivemd/worktrees/TASK-051`) and `worktree.branch` (`hivemd/task-051`). The agent works and commits there; `complete_task` removes the clean checkout but keeps the branch for you to merge (`git merge hivemd/task-051`). A worktree with uncommitted changes is never deleted. Worktrees need a local git repository, so the Cloudflare Worker supports path locks only.
