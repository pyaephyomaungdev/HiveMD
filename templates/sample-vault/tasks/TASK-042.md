---
id: TASK-042
title: Move login validation messages to i18n JSON
status: ready
complexity: low
preferred_model: null
cluster: "[[module-auth]]"
depends_on:
  - "[[TASK-040]]"
related_docs:
  - "[[auth-schema]]"
  - "[[i18n-guide]]"
assignee: null
resolved_model: null
evidence_required:
  - git_commit
  - test_output
---

## Objective
Login form validation error message တွေကို hardcoded text ကနေ i18n JSON ဖိုင်ထဲ ပြောင်းထည့်ပေးရန်။

## Agent Handoff Notes
- [Antigravity]: Schema ကို [[auth-schema]] မှာ အတည်ပြုပြီးပါပြီ။

## Evidence (Auto-filled by Hivemark MCP on completion)
