import { KeyRound } from "lucide-react";
import { AgentLogoSvg } from "@/components/ui/agent-logos";
import { CodeSnippet, SectionCard } from "./DocsPrimitives";
import {
  DOCS_IDE_CONFIGS,
  DOCS_MCP_TOOLS,
  DOCS_RBAC_ROLES,
} from "./docs-sections";

export interface DocsSectionContentProps {
  copiedKey: string | null;
  onCopy: (key: string, text: string) => void;
}

/** The eight documentation chapters, in reading order. */
export function DocsSectionContent({
  copiedKey,
  onCopy,
}: DocsSectionContentProps) {
  return (
    <>
      <SectionCard
        id="quickstart"
        title="1. Personal Quickstart (Zero Config)"
        badge="Default · Offline SQLite WAL"
      >
        <p>
          Personal Mode requires <strong className="text-hm-ink">zero cloud accounts</strong>,{" "}
          <strong className="text-hm-ink">zero Postgres</strong>,{" "}
          <strong className="text-hm-ink">zero `.env`</strong>, and{" "}
          <strong className="text-hm-ink">zero sign-in</strong>. Fresh setups start clean
          with <strong className="text-hm-ink">0 default tasks</strong> inside{" "}
          <code className="font-mono text-hm-ink">./.hivemd/vault</code> (with an
          auto-generated <code className="font-mono text-hm-ink">.hivemark/.gitignore</code>
          ), storing locks and your <code className="font-mono text-hm-ink">[[wikilink]]</code>{" "}
          graph in <code className="font-mono text-hm-ink">.hivemark/hivemark.db</code>{" "}
          using Node.js built-in <code className="font-mono text-hm-ink">node:sqlite</code>{" "}
          in WAL mode.
        </p>
        <CodeSnippet
          label="Zero-Clone npm Quickstart — Install, Update & Local Web"
          copiedKey={copiedKey}
          onCopy={onCopy}
          code={`# 1. Install or update HiveMD (interactive wizard + clean ./.hivemd/vault + IDE MCP + /next-hivemd workflow)
npx -y hivemd@latest init

# 2. Launch the built-in Local Web Dashboard (Vault · Kanban · Graph) at http://localhost:4310/app
npx -y hivemd@latest web`}
        />
        <CodeSnippet
          label="Full Local Web Dashboard + API (From Source)"
          copiedKey={copiedKey}
          onCopy={onCopy}
          code={`git clone https://github.com/pyaephyomaungdev/HiveMD.git
cd HiveMD
pnpm install && pnpm build
pnpm run setup   # interactive wizard + links hivemd CLI
pnpm run dev     # open http://hivemd.localhost:4310 (or hivemd open)`}
        />
      </SectionCard>

      <SectionCard
        id="auto-connect"
        title="2. Auto-Detect & Connect IDEs"
        badge="One-Command Registration"
      >
        <p>
          AI coding agents (Antigravity, Claude Code, Codex, Cursor, Gemini
          CLI, OpenCode, ZCode) do not scan arbitrary running ports for
          security reasons — they only load MCP servers listed in their
          config files. HiveMD includes{" "}
          <code className="font-mono text-hm-ink">hivemd connect</code> (plus
          a 1-click button inside <strong className="text-hm-ink">Dashboard → MCP &amp; Keys</strong>)
          to detect installed IDEs on your machine, back up existing configs (
          <code className="font-mono text-hm-ink">.bak</code>), and safely merge{" "}
          <code className="font-mono text-hm-ink">mcpServers.hivemd</code> without
          touching your other MCP servers.
        </p>

        <div className="grid gap-2.5 sm:grid-cols-2">
          {DOCS_IDE_CONFIGS.map((ide) => (
            <div
              key={ide.id}
              className="flex items-center gap-3 rounded-[8px] border border-hm-border bg-hm-canvas p-3"
            >
              <AgentLogoSvg brand={ide.id} className="h-5 w-5 shrink-0" />
              <div className="min-w-0">
                <div className="text-[13px] font-semibold text-hm-ink">
                  {ide.name}
                </div>
                <div className="truncate font-mono text-[11px] text-hm-ink-muted">
                  {ide.path}
                </div>
              </div>
            </div>
          ))}
        </div>

        <CodeSnippet
          label="Preview & auto-connect all detected IDEs"
          copiedKey={copiedKey}
          onCopy={onCopy}
          code={`# 1. Preview what IDEs are detected (no files modified)
pnpm run connect -- --dry-run

# 2. Auto-connect detected IDEs to your vault (creates .bak backup first)
pnpm run connect -- --vault ./templates/sample-vault

# 3. Connect to a Remote Team Cloudflare Worker URL instead
pnpm run connect -- --url https://your-hivemd.workers.dev/api/mcp --token hmd_agent_...

# 4. Cleanly remove HiveMD from IDE configs
pnpm run disconnect`}
        />
      </SectionCard>

      <SectionCard
        id="vault-graph"
        title="3. Built-in Markdown Vault & Wikilink Graph"
        badge="Plain .md on disk"
      >
        <p>
          Every note, cluster hub, task card, and agent log is a plain{" "}
          <code className="font-mono text-hm-ink">.md</code> file on disk (or in
          Cloudflare D1 in Team Cloud mode). Edit in Split Mode with live{" "}
          <code className="font-mono text-hm-ink">[[wikilink]]</code> autocomplete,
          YAML frontmatter properties, interactive{" "}
          <code className="font-mono text-hm-ink">- [ ]</code> checkboxes, Obsidian
          callouts (<code className="font-mono text-hm-ink">&gt; [!NOTE]</code>),
          and screenshot paste/upload.
        </p>
        <div className="grid gap-2 text-[13px] sm:grid-cols-2">
          <div className="rounded-[8px] border border-hm-border bg-hm-canvas p-3">
            <div className="font-semibold text-hm-ink">Keyboard Shortcuts</div>
            <ul className="mt-1.5 space-y-1 font-mono text-[12px]">
              <li>⌘K — Quick Switcher</li>
              <li>⌘\ — Collapse / Expand Sidebar</li>
              <li>⌘S — Save Note Now</li>
              <li>⌘B / ⌘I — Bold / Italic</li>
            </ul>
          </div>
          <div className="rounded-[8px] border border-hm-border bg-hm-canvas p-3">
            <div className="font-semibold text-hm-ink">Graph Subgraph Context</div>
            <p className="mt-1.5 text-[12px]">
              <code className="font-mono text-hm-ink">get_graph_context</code>{" "}
              returns only 1-hop or 2-hop linked docs around a task, cutting
              agent prompt tokens by up to 94%.
            </p>
          </div>
        </div>
      </SectionCard>

      <SectionCard
        id="mcp-reference"
        title="4. MCP Server Reference (14 Tools + /next-hivemd)"
        badge="Stdio & Streamable HTTP"
      >
        <p>
          HiveMD exposes 14 tools over both local{" "}
          <code className="font-mono text-hm-ink">stdio</code> and Streamable HTTP (
          <code className="font-mono text-hm-ink">/api/mcp</code>):
        </p>
        <div className="overflow-hidden rounded-[8px] border border-hm-border">
          <table className="w-full text-left text-[12px]">
            <thead className="border-b border-hm-border bg-hm-subtle/80 text-hm-ink">
              <tr>
                <th className="px-3 py-2 font-semibold">Tool</th>
                <th className="px-3 py-2 font-semibold">Purpose</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hm-border bg-hm-canvas">
              {DOCS_MCP_TOOLS.map(([tool, desc]) => (
                <tr key={tool}>
                  <td className="px-3 py-2 font-mono text-hm-ink">{tool}</td>
                  <td className="px-3 py-2">{desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionCard>

      <SectionCard
        id="sync-architecture"
        title="5. How SQLite WAL, Cloudflare D1 & PostgreSQL Sync Work"
        badge="Hybrid Storage"
      >
        <p>
          HiveMD separates <strong className="text-hm-ink">coordination state</strong>{" "}
          (tasks, atomic locks, graph nodes/edges, audit logs, tokens) from{" "}
          <strong className="text-hm-ink">Markdown files</strong>:
        </p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            <strong className="text-hm-ink">Personal Local (SQLite WAL):</strong>{" "}
            Zero config. Multiple local agents share{" "}
            <code className="font-mono text-hm-ink">.hivemark/hivemark.db</code>{" "}
            with <code className="font-mono text-hm-ink">BEGIN IMMEDIATE</code>{" "}
            locking on the same machine.
          </li>
          <li>
            <strong className="text-hm-ink">Cloudflare Free Cloud (Workers + D1 + R2):</strong>{" "}
            Both coordination state and <code className="font-mono text-hm-ink">vault_files</code>{" "}
            live in Cloudflare D1, using single-statement atomic{" "}
            <code className="font-mono text-hm-ink">UPDATE ... RETURNING *</code>{" "}
            for race-free team claims.
          </li>
          <li>
            <strong className="text-hm-ink">Git + D1 or Docker + Postgres:</strong>{" "}
            Keep <code className="font-mono text-hm-ink">.md</code> files in Git
            (or Docker volume) while sharing atomic task locks across remote machines.
          </li>
        </ul>
      </SectionCard>

      <SectionCard
        id="team-setup"
        title="6. Opt-In Team Setup (Free Cloudflare D1 & Docker)"
        badge="$0/mo Free Tier"
      >
        <p>
          Use the interactive wizard (<code className="font-mono text-hm-ink">pnpm run setup</code>)
          or deploy directly to Cloudflare Workers + D1:
        </p>
        <CodeSnippet
          label="Free Cloudflare Workers + D1 Team Deployment"
          copiedKey={copiedKey}
          onCopy={onCopy}
          code={`pnpm run setup:cloudflare
# Follows:
# 1. npx wrangler login
# 2. npx wrangler d1 create hivemd-db   (set database_id in wrangler.jsonc)
# 3. npx wrangler d1 migrations apply hivemd-db --remote
# 4. pnpm --filter @hivemark/web build
# 5. printf '%s' '<YOUR_32_CHAR_ADMIN_TOKEN>' | npx wrangler secret put HIVEMARK_ADMIN_TOKEN
# 6. npx wrangler deploy`}
        />
        <CodeSnippet
          label="Self-Hosted Docker + PostgreSQL 16"
          copiedKey={copiedKey}
          onCopy={onCopy}
          code={`pnpm run setup -- --mode=postgres
docker compose up -d`}
        />
      </SectionCard>

      <SectionCard
        id="security-rbac"
        title="7. Security Hardening & Scoped RBAC"
        badge="RBAC · CSRF · rate limits"
      >
        <p>
          Team deployments fail closed if{" "}
          <code className="font-mono text-hm-ink">AUTH_MODE=local</code> is used
          on non-loopback hosts (<code className="font-mono text-hm-ink">0.0.0.0</code>)
          or remote databases (<code className="font-mono text-hm-ink">d1://</code>,{" "}
          <code className="font-mono text-hm-ink">postgres://</code>).
        </p>
        <div className="grid gap-2.5 sm:grid-cols-3">
          {DOCS_RBAC_ROLES.map((item) => (
            <div
              key={item.role}
              className="rounded-[8px] border border-hm-border bg-hm-canvas p-3"
            >
              <div className="flex items-center gap-1.5 font-mono text-[12px] font-semibold text-hm-ink">
                <KeyRound className="h-3.5 w-3.5 text-hm-accent" />
                {item.role}
              </div>
              <p className="mt-1 text-[12px]">{item.desc}</p>
            </div>
          ))}
        </div>
        <p className="text-[13px]">
          Additional protections include SHA-256 hashed tokens,{" "}
          <code className="font-mono text-hm-ink">HttpOnly; SameSite=Strict</code>{" "}
          session cookies with CSRF origin checks, MCP HTTP DNS-rebinding{" "}
          <code className="font-mono text-hm-ink">Host</code> allowlists, PNG/JPEG/WebP/GIF
          binary magic-byte verification, <code className="font-mono text-hm-ink">429</code>{" "}
          auth rate limiting, and secret scrubbing in audit logs. Built-in trust
          pages are available at{" "}
          <code className="font-mono text-hm-ink">/security</code>,{" "}
          <code className="font-mono text-hm-ink">/privacy</code>, and{" "}
          <code className="font-mono text-hm-ink">/terms</code>. Deleting tasks from the
          Dashboard Inspector moves their Markdown source safely into{" "}
          <code className="font-mono text-hm-ink">.hivemark/trash/</code> rather than
          permanently erasing it.
        </p>
      </SectionCard>

      <SectionCard
        id="updates"
        title="8. Updating HiveMD (OTA & Self-Update)"
        badge="Zero Re-Clone"
      >
        <p>
          You <strong className="text-hm-ink">never need to re-clone</strong> HiveMD to
          update, and your <code className="font-mono text-hm-ink">.hivemd/vault/</code>{" "}
          notes and database are always preserved. The Dashboard checks{" "}
          <code className="font-mono text-hm-ink">GET /api/system/version</code> (24h
          cache, offline-safe) and displays an <strong className="text-hm-ink">Update</strong>{" "}
          pill in the sidebar footer whenever a newer release is published.
        </p>
        <CodeSnippet
          label="Update commands by install mode"
          copiedKey={copiedKey}
          onCopy={onCopy}
          code={`# Global npm CLI (or check installed version)
npm install -g hivemd@latest
hivemd --version

# Or self-update / dry-run check
hivemd update
hivemd update --dry-run

# Local Git Clone — sync local changes to your global hivemd binary
pnpm install:global

# Self-Hosted Docker Team Mode
docker compose pull && docker compose up -d

# Cloudflare Worker Team Mode
# Automatic OTA on v*.*.* Git tag via .github/workflows/release.yml — just refresh!`}
        />
      </SectionCard>
    </>
  );
}
