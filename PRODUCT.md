# PRODUCT.md — Hivemark

**Tagline:** Obsidian-native shared brain and task coordinator for multi-agent teams.

## 1. Who Uses Hivemark
- Solo developers and engineering teams coordinating multiple AI coding agents (**Antigravity**, **Claude Code**, **Cursor**, **ZCode**) against one local-first Obsidian Markdown vault.
- Humans inspect, edit, and prioritize tasks directly in Obsidian or the Hivemark Web Dashboard while agents claim, read graph-scoped context, hand off, and complete tasks with verified evidence via MCP.

## 2. Surfaces & Modes
| Route | Surface | Mode | Primary Job |
|---|---|---|---|
| `/` | Public Landing Page | **Persuade** | Explain the Obsidian-native blackboard architecture, show a live HTML product frame, and convert visitors into opening `/app`. |
| `/app` | Web Dashboard (Kanban, Graph, Agents & Logs, Models) | **Operate** | Scan task status, inspect `[[wikilink]]` subgraphs and Markdown, monitor active 30-min agent leases, audit evidence, and manage model tiers. |

## 3. Hard Constraints
- **Source of Truth:** Plain Markdown (`.md`) with YAML frontmatter.
- **Light-Mode Default:** High-legibility warm paper blackboard aesthetic designed for long coding sessions alongside Obsidian/IDE windows.
- **Bilingual Support:** English UI chrome + Burmese (`Noto Sans Myanmar`) content support with `1.65` line-height in Markdown/task objectives.
- **Evidence-First:** No task can be marked `done` without verified Git commit + concrete test output.
