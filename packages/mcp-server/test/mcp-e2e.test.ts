import { execFile } from "node:child_process";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, describe, expect, it } from "vitest";
import {
  HivemarkService,
  createHivemarkMcpServer,
  handleHivemarkMcpHttpRequest,
} from "../src/index.js";

const execFileAsync = promisify(execFile);
const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function setupVaultAndGitRepo(): Promise<{
  vaultDir: string;
  repoDir: string;
  commitSha: string;
}> {
  const vaultDir = await makeTempDir("hm-e2e-vault-");
  const repoDir = await makeTempDir("hm-e2e-repo-");

  const monorepoRoot = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../.."
  );
  await cp(path.join(monorepoRoot, "templates", "sample-vault"), vaultDir, {
    recursive: true,
  });

  const gitEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: "Hivemark Agent",
    GIT_AUTHOR_EMAIL: "agent@hivemark.local",
    GIT_COMMITTER_NAME: "Hivemark Agent",
    GIT_COMMITTER_EMAIL: "agent@hivemark.local",
  };
  await execFileAsync("git", ["init"], { cwd: repoDir, env: gitEnv });
  await writeFile(
    path.join(repoDir, "login-i18n.json"),
    '{"auth.invalid_credentials":"Invalid credentials"}\n',
    "utf8"
  );
  await execFileAsync("git", ["add", "login-i18n.json"], {
    cwd: repoDir,
    env: gitEnv,
  });
  await execFileAsync(
    "git",
    ["commit", "-m", "feat(auth): move validation messages to i18n JSON"],
    { cwd: repoDir, env: gitEnv }
  );
  const { stdout } = await execFileAsync("git", ["rev-parse", "HEAD"], {
    cwd: repoDir,
    env: gitEnv,
  });

  return { vaultDir, repoDir, commitSha: stdout.trim() };
}

function parseToolJson(result: Awaited<ReturnType<Client["callTool"]>>): unknown {
  const first = (result.content as Array<{ type: string; text?: string }>)[0];
  return JSON.parse(first?.text ?? "{}");
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((d) => rm(d, { recursive: true, force: true }))
  );
});

describe("MCP Server E2E", () => {
  it("runs all 5 MVP tools and resources over real MCP protocol", async () => {
    const { vaultDir, repoDir, commitSha } = await setupVaultAndGitRepo();

    const service = new HivemarkService({
      vaultPath: vaultDir,
      repoRoot: repoDir,
      defaultAgentId: "antigravity",
      skipRemoteModelSync: true,
    });
    await service.initialize();

    const mcpServer = createHivemarkMcpServer(service);
    const client = new Client(
      { name: "hivemark-test-client", version: "0.1.0" },
      { capabilities: {} }
    );

    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    await Promise.all([
      mcpServer.connect(serverTransport),
      client.connect(clientTransport),
    ]);

    try {
      // 1. create_task depending on TASK-042 -> should be backlog (TASK-044)
      const createRes = await client.callTool({
        name: "create_task",
        arguments: {
          title: "Verify Burmese validation fallback",
          objective: "Ensure Burmese strings render cleanly in login form.",
          complexity: "low",
          cluster: "module-auth",
          depends_on: ["TASK-042"],
          related_docs: ["i18n-guide"],
        },
      });
      const created = parseToolJson(createRes) as {
        task: { id: string; status: string };
        relPath: string;
      };
      expect(created.task.id).toBe("TASK-044");
      expect(created.task.status).toBe("backlog");

      // 2. claim_next_task by antigravity -> claims TASK-042
      const claimRes = await client.callTool({
        name: "claim_next_task",
        arguments: {
          agent_id: "antigravity",
          current_model: "google/gemini-2.5-flash",
        },
      });
      const claimed = parseToolJson(claimRes) as {
        claimed: boolean;
        task: { id: string; status: string; assignee: string };
      };
      expect(claimed.claimed).toBe(true);
      expect(claimed.task.id).toBe("TASK-042");
      expect(claimed.task.status).toBe("claimed");

      // 3. get_graph_context(TASK-042, depth=1) -> returns connected docs
      const graphRes = await client.callTool({
        name: "get_graph_context",
        arguments: { task_id: "TASK-042", depth: 1 },
      });
      const graph = parseToolJson(graphRes) as {
        documents: Array<{ slug: string }>;
      };
      const slugs = graph.documents.map((d) => d.slug);
      expect(slugs).toContain("task-042");
      expect(slugs).toContain("module-auth");
      expect(slugs).toContain("auth-schema");
      expect(slugs).toContain("i18n-guide");

      // 4. handoff_task -> releases lock and writes handoff note to disk
      const handoffRes = await client.callTool({
        name: "handoff_task",
        arguments: {
          task_id: "TASK-042",
          agent_id: "antigravity",
          notes: "Extracted keys; handing off final i18n wiring to Claude Code.",
        },
      });
      const handedOff = parseToolJson(handoffRes) as {
        task: { status: string; assignee: string | null };
      };
      expect(handedOff.task.status).toBe("ready");
      expect(handedOff.task.assignee).toBeNull();

      const mdAfterHandoff = await readFile(
        path.join(vaultDir, "tasks/TASK-042.md"),
        "utf8"
      );
      expect(mdAfterHandoff).toContain(
        "- [antigravity]: Extracted keys; handing off final i18n wiring to Claude Code."
      );

      // 5. Second agent claims TASK-042
      const claim2Res = await client.callTool({
        name: "claim_next_task",
        arguments: {
          agent_id: "claude-code",
          current_model: "anthropic/claude-sonnet-4",
        },
      });
      const claimed2 = parseToolJson(claim2Res) as {
        task: { id: string; assignee: string };
      };
      expect(claimed2.task.id).toBe("TASK-042");

      // 5b. get_task / renew_lease / recommend_model
      const getTaskRes = parseToolJson(
        await client.callTool({
          name: "get_task",
          arguments: { task_id: "task-042" },
        })
      ) as {
        task: { id: string; status: string; assignee: string };
        relPath: string | null;
        markdown: string | null;
      };
      expect(getTaskRes.task.id).toBe("TASK-042");
      expect(getTaskRes.task.assignee).toBe("claude-code");
      expect(getTaskRes.relPath).toBe("tasks/TASK-042.md");
      expect(getTaskRes.markdown).toContain("TASK-042");

      const missingTask = await client.callTool({
        name: "get_task",
        arguments: { task_id: "TASK-999" },
      });
      expect(missingTask.isError).toBe(true);

      const wrongOwner = await client.callTool({
        name: "renew_lease",
        arguments: { task_id: "TASK-042", agent_id: "antigravity" },
      });
      expect(wrongOwner.isError).toBe(true);

      const before = (
        parseToolJson(
          await client.callTool({
            name: "get_task",
            arguments: { task_id: "TASK-042" },
          })
        ) as { task: { leaseExpiresAt: string } }
      ).task.leaseExpiresAt;
      await new Promise((r) => setTimeout(r, 15));
      const renewed = parseToolJson(
        await client.callTool({
          name: "renew_lease",
          arguments: { task_id: "TASK-042", agent_id: "claude-code" },
        })
      ) as { leaseExpiresAt: string; task: { status: string } };
      expect(renewed.task.status).toBe("claimed");
      expect(Date.parse(renewed.leaseExpiresAt)).toBeGreaterThan(
        Date.parse(before)
      );

      const rec = parseToolJson(
        await client.callTool({
          name: "recommend_model",
          arguments: {
            task_id: "TASK-042",
            current_model: "google/gemini-2.5-flash",
          },
        })
      ) as {
        taskId: string;
        complexity: string;
        currentModelCanClaim: boolean;
        routing: { resolvedModel: string };
      };
      expect(rec.taskId).toBe("TASK-042");
      expect(typeof rec.routing.resolvedModel).toBe("string");

      const recByTier = parseToolJson(
        await client.callTool({
          name: "recommend_model",
          arguments: { complexity: "high", current_model: "auto" },
        })
      ) as { currentModelCanClaim: boolean; complexity: string };
      expect(recByTier.complexity).toBe("high");
      expect(recByTier.currentModelCanClaim).toBe(true);

      const recNoInput = await client.callTool({
        name: "recommend_model",
        arguments: {},
      });
      expect(recNoInput.isError).toBe(true);

      // 6. complete_task without valid test evidence -> rejected by Evidence Gate
      const badComplete = await client.callTool({
        name: "complete_task",
        arguments: {
          task_id: "TASK-042",
          agent_id: "claude-code",
          evidence: {
            git_commit: { commitSha },
            test_output: {
              command: "pnpm test",
              exitCode: 0,
              summary: "ok",
            },
          },
        },
      });
      expect(badComplete.isError).toBe(true);

      // 7. complete_task with real commit + concrete test output -> passes & unlocks TASK-043 & TASK-044
      const okComplete = await client.callTool({
        name: "complete_task",
        arguments: {
          task_id: "TASK-042",
          agent_id: "claude-code",
          resolved_model: "anthropic/claude-sonnet-4",
          evidence: {
            git_commit: { commitSha },
            test_output: {
              command: "pnpm test",
              exitCode: 0,
              summary: "14 passed (14)",
              passedCount: 14,
            },
          },
        },
      });
      expect(okComplete.isError).toBeFalsy();
      const completed = parseToolJson(okComplete) as {
        task: { status: string };
        unlockedTaskIds: string[];
      };
      expect(completed.task.status).toBe("done");
      expect(completed.unlockedTaskIds.sort()).toEqual(["TASK-043", "TASK-044"]);

      const task42Disk = await readFile(
        path.join(vaultDir, "tasks/TASK-042.md"),
        "utf8"
      );
      expect(task42Disk).toContain("status: done");
      expect(task42Disk).toContain(commitSha.slice(0, 7));

      const task43Disk = await readFile(
        path.join(vaultDir, "tasks/TASK-043.md"),
        "utf8"
      );
      expect(task43Disk).toContain("status: ready");

      // 8. Verify MCP board summary resource
      const summaryResource = await client.readResource({
        uri: "hivemark://board/summary",
      });
      const summaryText =
        (summaryResource.contents[0] as { text?: string })?.text ?? "{}";
      const summary = JSON.parse(summaryText) as {
        countsByStatus: Record<string, number>;
      };
      expect(summary.countsByStatus.done).toBe(2); // TASK-040 + TASK-042
      expect(summary.countsByStatus.ready).toBe(2); // TASK-043 + TASK-044

      // 9. Verify new Vault & Lock tools + tasks/ write guard + ResourceTemplate + Prompt
      const listTasksRes = await client.callTool({
        name: "list_tasks",
        arguments: { status: "ready" },
      });
      const listedTasks = parseToolJson(listTasksRes) as {
        tasks: Array<{ id: string }>;
      };
      expect(listedTasks.tasks.map((t) => t.id)).toContain("TASK-043");

      const searchVaultRes = await client.callTool({
        name: "search_vault_notes",
        arguments: { query: "auth.invalid_credentials" },
      });
      const searchVault = parseToolJson(searchVaultRes) as {
        results: Array<{ relPath: string }>;
      };
      expect(searchVault.results[0]?.relPath).toBe("knowledge/auth-schema.md");

      const readVaultRes = await client.callTool({
        name: "read_vault_note",
        arguments: { path_or_slug: "auth-schema" },
      });
      const readVault = parseToolJson(readVaultRes) as { content: string };
      expect(readVault.content).toContain("auth.invalid_credentials");

      // Security guard: write_vault_note must block direct writes to tasks/
      const blockedWriteRes = await client.callTool({
        name: "write_vault_note",
        arguments: {
          rel_path: "tasks/TASK-043.md",
          content: "---\nid: TASK-043\nstatus: done\n---\nBypass!",
        },
      });
      expect(blockedWriteRes.isError).toBe(true);

      // Allowed write under knowledge/
      const okWriteRes = await client.callTool({
        name: "write_vault_note",
        arguments: {
          rel_path: "knowledge/mcp-architecture.md",
          content: "# MCP Architecture\nLinked to [[auth-schema]].\n",
        },
      });
      expect(okWriteRes.isError).toBeFalsy();

      // Dynamic resource template read
      const noteResource = await client.readResource({
        uri: "hivemark://vault/note/auth-schema",
      });
      expect(
        (noteResource.contents[0] as { text?: string })?.text
      ).toContain("auth.invalid_credentials");

      // MCP Prompt next-task
      const promptRes = await client.getPrompt({
        name: "next-task",
        arguments: { current_model: "google/gemini-2.5-flash" },
      });
      expect(promptRes.messages[0]?.role).toBe("user");
    } finally {
      await client.close();
      await mcpServer.close();
      await service.close();
    }
  });

  it("serves Streamable HTTP MCP requests via handleHivemarkMcpHttpRequest", async () => {
    const { vaultDir, repoDir } = await setupVaultAndGitRepo();
    const service = new HivemarkService({
      vaultPath: vaultDir,
      repoRoot: repoDir,
      defaultAgentId: "claude-code",
      skipRemoteModelSync: true,
    });
    await service.initialize();

    const httpServer = createServer((req, res) => {
      void handleHivemarkMcpHttpRequest(service, req, res);
    });
    await new Promise<void>((resolve) => {
      httpServer.listen(0, "127.0.0.1", () => resolve());
    });

    const address = httpServer.address();
    const port = typeof address === "object" && address ? address.port : 0;
    const client = new Client(
      { name: "hivemark-http-client", version: "0.1.0" },
      { capabilities: {} }
    );
    const transport = new StreamableHTTPClientTransport(
      new URL(`http://127.0.0.1:${port}/mcp`)
    );

    try {
      await client.connect(transport);
      const tools = await client.listTools();
      expect(tools.tools.map((t) => t.name)).toContain("write_vault_note");
      expect(tools.tools.map((t) => t.name)).toContain("list_tasks");

      const treeRes = await client.callTool({
        name: "list_vault_tree",
        arguments: {},
      });
      const treeJson = parseToolJson(treeRes) as { tree: unknown[] };
      expect(treeJson.tree.length).toBeGreaterThan(0);
    } finally {
      await client.close();
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
      await service.close();
    }
  });
});
