---
id: TASK-040
title: Define canonical auth validation error keys
status: done
complexity: medium
preferred_model: null
cluster: "[[module-auth]]"
depends_on: []
related_docs:
  - "[[auth-schema]]"
assignee: antigravity
resolved_model: gemini-2.5-pro
evidence_required:
  - git_commit
  - test_output
---

## Objective
Standardize authentication validation error codes in [[auth-schema]] before migrating UI messages.

## Agent Handoff Notes
- [Antigravity]: Schema ကို [[auth-schema]] မှာ အတည်ပြုပြီးပါပြီ။

## Evidence (Auto-filled by Hivemark MCP on completion)
- **Completed At:** 2026-12-08T09:00:00Z
- **Agent:** antigravity (`gemini-2.5-pro`)
- **Git Commit:** `a1b2c3d` — `feat(auth): define canonical error codes`
- **Test Output:** `12 passed (12)`
