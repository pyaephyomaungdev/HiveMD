# HiveMD `/next` Agent Workflow Rule

When the user invokes `/next` (or asks you to pick up the next HiveMD task), follow this exact protocol:

1. **Claim a task:** Call `claim_next_task` with your `current_model` (and optional `cluster`).
   - Use `resume_task` when the user supplies a checkpoint. Verify the saved commit and local edits before changing files.
   - If a tool returns `RepositoryBindingError`, stop and show the user its message. Do not change the MCP config or use another repository to get past it.
   - Use `list_tasks` if you need to inspect backlog/claimed tasks first.
   - If `claimed: false`, report that no matching ready tasks remain and stop. A `scopeConflicts` list means other agents currently hold those paths.
   - If the result has `worktree.path`, `cd` into it and do **all** edits, tests and commits there (branch `hivemd/<task-id>`). Never edit the main checkout while another agent works in parallel.
   - If the task has a `scope`, only modify files inside those paths.
2. **Load Graph-Aware Context:** Call `get_graph_context` with `task_id` and `depth: 1` (use `depth: 2` only if you need broader architecture context). Use `search_vault_notes`, `read_vault_note`, or `list_vault_tree` if you need additional docs, and `write_vault_note` to document architecture notes under `knowledge/` or `clusters/`. Do NOT scan unrelated files.
3. **Execute & Verify:**
   - Implement the task objective cleanly. For long-running work, call `renew_lease` with `task_id` periodically so the lock is not reaped and handed to another agent.
   - Save `report_progress` after meaningful edits, test runs, or a blocker. Use the current agent ID and copy `task.claimedAt` from the claim to `claimed_at`.
   - Run the project's real test/typecheck/lint suite and record the exact passing summary. Save a final checkpoint before handing off.
   - Commit your changes cleanly in git (`git commit`).
   - Capture decisions, references, and blockers in `report_progress.context`.
   - If you open a GitHub PR, save the final checkpoint and call `link_task_pull_request` with its URL and the active claim. This submits the task for Review and releases the lease. Stop once the task enters Review.
   - For a cross-machine handoff, include `git.published_branch` with `commit_sha` and `dirty: false` in the checkpoint after verifying the remote branch contains the commit.
4. **Complete or Handoff:**
   - For work that does not go through a PR, if all requirements and tests pass: call `complete_task` with `task_id` and `evidence: { git_commit: { commitSha }, test_output: { command, exitCode: 0, summary, passedCount } }`.
   - Never mark a task done without real evidence. If blocked or needing a higher-tier model, call `handoff_task` with `task_id`, `next_complexity`, and clear `notes`. If you need to abandon a task without handoff notes, call `release_task_lock`.
