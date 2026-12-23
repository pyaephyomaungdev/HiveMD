import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { KanbanView } from "@/components/dashboard/KanbanView";
import { TaskActivity } from "@/components/dashboard/TaskActivity";
import { CopyButton } from "@/components/ui/copy-button";
import { MarkdownView } from "@/components/ui/markdown-view";
import { NativeDialog } from "@/components/ui/native-dialog";
import { SAMPLE_TASKS } from "@/data/sample-data";
import { safeSetHTML } from "@/lib/sanitize";

afterEach(() => {
  window.history.pushState({}, "", "/");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function renderOfflineDashboard() {
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));
  window.history.pushState({}, "", "/app");
  render(<App />);
  await screen.findByText("TASK-042");
}

describe("Hivemd Web App", () => {
  it("shows task checkpoints, prepares a resume instruction, and loads the committed diff", async () => {
    const [first] = SAMPLE_TASKS;
    const task = { ...first!, status: "ready" as const };
    const checkpoint = {
      id: "e2057313-0617-4c6b-86e9-ee81a373b02f",
      agentId: "agent-a",
      createdAt: "2026-12-19T12:00:00.000Z",
      stage: "testing" as const,
      summary: "Saved a working commit",
      next_step: "Run the final check",
      git: { branch: "hivemd/task-042", commit_sha: "a".repeat(40), dirty: false, published_branch: "hivemd/feature" },
      context: { decisions: ["Keep the database layout"], references: ["knowledge/schema.md"], blocker: "Waiting for CI" },
    };
    const fetchDiff = vi.fn().mockResolvedValue({ patch: "+Saved change", truncated: false });
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", Object.create(navigator, { clipboard: { value: { writeText } } }));
    render(<TaskActivity task={task} checkpoints={[checkpoint, { ...checkpoint, id: "earlier", summary: "Started work", git: { ...checkpoint.git, dirty: true } }]}
      git={{ source: "local", files: ["README.md"], commits: [{ sha: "a".repeat(40), subject: "Document task" }] }}
      fetchDiff={fetchDiff} fetchPullRequest={vi.fn()} />);

    expect(screen.getByText("Saved a working commit")).toBeInTheDocument();
    expect(screen.getAllByText("Keep the database layout")[0]).toBeVisible();
    expect(screen.getByText("Checkpoint history · 2")).toBeInTheDocument();
    expect(screen.getByText("Remote verification needed")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Resume from checkpoint" }));
    fireEvent.click(screen.getByRole("button", { name: "Copy resume instruction" }));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining(checkpoint.git.commit_sha));
    expect(screen.getAllByRole("link", { name: "knowledge/schema.md" })[0]).toHaveAttribute("href", "/app/vault?note=knowledge%2Fschema.md");
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining(checkpoint.git.published_branch));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining(checkpoint.next_step));
    expect(writeText).toHaveBeenCalledWith(expect.not.stringContaining('"previous_agent_stopped":true'));
    await screen.findByRole("button", { name: "Copied" });

    fireEvent.change(screen.getByRole("combobox", { name: "Checkpoint to resume" }), { target: { value: "earlier" } });
    expect(screen.getByText("Local checkout required")).toBeVisible();
    fireEvent.click(screen.getByRole("checkbox", { name: "The previous agent has stopped editing the task." }));
    fireEvent.click(screen.getByRole("button", { name: "Copy resume instruction" }));
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining('"checkpoint_id":"earlier"'));
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining('"previous_agent_stopped":true'));
    await screen.findByRole("button", { name: "Copied" });
    fireEvent.click(screen.getByRole("button", { name: "View committed diff" }));
    expect(await screen.findByText("+Saved change")).toBeInTheDocument();
    expect(fetchDiff).toHaveBeenCalledWith(task.id);
  });

  it("shows the PR link, CI results and files from the recorded merge commit", async () => {
    const task = SAMPLE_TASKS[0]!;
    const url = "https://github.com/example/project/pull/42";
    const snapshot = { status: "merged" as const, ci: "passed" as const, checkedAt: "2026-12-19T10:05:00Z" };
    const link = { id: "link-42", url, agentId: "agent-a", createdAt: "2026-12-19T10:00:00Z", snapshot };
    const fetchSummary = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json(snapshot));
    const fetchPullRequest = vi.fn().mockResolvedValue({
      title: "Document task",
      status: "merged",
      base: "main",
      headSha: "a".repeat(40),
      mergeSha: "b".repeat(40),
      checks: [{ name: "Build", result: "success" }],
      checksIncomplete: false,
      files: [{ path: "README.md", status: "modified" }],
      filesIncomplete: false,
      mergeFiles: [{ path: "CHANGELOG.md", status: "added" }],
      mergeFilesIncomplete: false,
    });
    render(<TaskActivity task={task} checkpoints={[]} fetchDiff={vi.fn()} pullRequests={[link]}
      events={[{ ...link, action: "task.pull_request_linked" }]} fetchPullRequest={fetchPullRequest} />);
    expect(screen.getByRole("link", { name: "example/project#42" })).toHaveAttribute("href", url);
    expect(screen.getByText("merged")).toBeVisible();
    expect(screen.getByText("CI passed")).toBeVisible();
    expect(screen.getByText(/Last checked/).querySelector("time")).toHaveAttribute("datetime", snapshot.checkedAt);
    expect(fetchPullRequest).not.toHaveBeenCalled();
    await waitFor(() => expect(fetchSummary).toHaveBeenCalledWith(expect.stringContaining("/link-42/status"), expect.anything()));
    fireEvent.click(screen.getByRole("button", { name: "Load GitHub details" }));
    expect(await screen.findByText("merged")).toBeVisible();
    expect(screen.getByText("success")).toBeVisible();
    expect(screen.getByRole("link", { name: "View merge commit" })).toHaveAttribute("href", `https://github.com/example/project/commit/${"b".repeat(40)}`);
    fireEvent.click(screen.getByText("Files in recorded merge commit · 1"));
    expect(screen.getByText("CHANGELOG.md")).toBeVisible();
    fireEvent.click(screen.getByText("Recent task events"));
    expect(screen.getByText("Pull request linked")).toBeVisible();
    expect(fetchPullRequest).toHaveBeenCalledWith(task.id, link.id);
  });

  it("opens wikilink aliases and headings while leaving code examples literal", async () => {
    const onSelectWikilink = vi.fn();
    const markdown = [
      "# Overview",
      "[[knowledge/Design.md#Deployment|Deploy guide]]",
      "[[#Overview|Back to overview]]",
      "[[knowledge/Design|Keep <strong>literal</strong>]]",
      "``[[inline]]``",
      "````md",
      "[[fenced]]",
      "````",
    ].join("\n\n");
    render(<MarkdownView markdown={markdown} onSelectWikilink={onSelectWikilink} />);
    const link = await screen.findByRole("link", { name: "Deploy guide" });
    fireEvent.click(link);
    expect(onSelectWikilink).toHaveBeenCalledWith("knowledge/design", "Deployment");
    fireEvent.click(screen.getByRole("link", { name: "Back to overview" }));
    expect(screen.getByRole("heading", { name: "Overview" })).toHaveFocus();
    expect(screen.getByRole("link", { name: "Keep <strong>literal</strong>" })).not.toContainHTML("<strong>");
    expect(screen.getByText("[[inline]]")).toBeInTheDocument();
    expect(screen.getByText("[[fenced]]")).toBeInTheDocument();
    expect(screen.getAllByRole("link")).toHaveLength(3);
  });

  it("shows GitHub review and merge outcomes on Board cards in Review", async () => {
    const tasks = SAMPLE_TASKS.slice(0, 2).map((task) => ({ ...task, status: "review" as const }));
    vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ reviews: {
      [tasks[0]!.id]: { status: "open", ci: "failed", review: "needed", url: "https://github.com/example/project/pull/42" },
      [tasks[1]!.id]: { status: "merged", url: "https://github.com/example/project/pull/43" },
    } }));
    render(<KanbanView tasks={tasks} live selectedTaskId={null} onSelectTask={vi.fn()}
      onClaimTask={vi.fn()} onOpenComplete={vi.fn()} onReleaseLock={vi.fn()} onNavigateToGraphNode={vi.fn()} />);
    expect(await screen.findByText("CI failed")).toBeInTheDocument();
    expect(screen.getByText("Review needed")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "PR merged" })).toHaveAttribute("href", "https://github.com/example/project/pull/43");
    expect(tasks.every((task) => task.status === "review")).toBe(true);
  });

  it("filters recovery and review blockers and opens resume instructions from the Board", async () => {
    const task = SAMPLE_TASKS[0]!;
    const checkpoint = {
      id: "c3303fde-de05-484e-85d2-6b739e9810df",
      agentId: "agent-a",
      stage: "testing" as const,
      createdAt: "2026-12-19T12:00:00Z",
      summary: "Saved changes",
      next_step: "Rerun the tests",
    };
    const recover = { ...task, id: "TASK-001", title: "Recover checkpoint", status: "ready" as const,
      recovery: { checkpointId: checkpoint.id, leaseExpired: true } };
    const expiry = { ...task, id: "TASK-002", title: "Expired active lease", status: "claimed" as const,
      leaseExpiresAt: "2000-01-01T00:00:00Z", recovery: { checkpointId: null, leaseExpired: false } };
    const ci = { ...task, id: "TASK-003", title: "Fix failing checks", status: "review" as const };
    const review = { ...task, id: "TASK-004", title: "Request approval", status: "review" as const };
    const approved = { ...task, id: "TASK-005", title: "Already approved", status: "review" as const };
    const ready = { ...task, id: "TASK-006", title: "Unstarted work", status: "ready" as const };
    const tasks = [recover, expiry, ci, review, approved, ready];
    vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ reviews: {
      [ci.id]: { status: "open", ci: "failed", review: "approval_recorded", url: "https://github.com/example/project/pull/42" },
      [review.id]: { status: "open", ci: "passed", review: "needed", url: "https://github.com/example/project/pull/43" },
      [approved.id]: { status: "open", ci: "passed", review: "approval_recorded", url: "https://github.com/example/project/pull/44" },
    } }));
    const openResume = vi.fn();
    render(<KanbanView tasks={tasks} live selectedTaskId={null} onSelectTask={vi.fn()}
      onOpenResume={openResume} onClaimTask={vi.fn()} onOpenComplete={vi.fn()}
      onReleaseLock={vi.fn()} onNavigateToGraphNode={vi.fn()} />);
    expect(await screen.findByText("CI failed")).toBeInTheDocument();
    const filter = screen.getByRole("button", { name: "Needs attention" });
    fireEvent.click(filter);
    expect(filter).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Recover checkpoint")).toBeInTheDocument();
    expect(screen.getAllByText("Lease expired")).toHaveLength(2);
    expect(screen.getByText("Fix failing checks")).toBeInTheDocument();
    expect(screen.getByText("Review needed")).toBeInTheDocument();
    expect(screen.queryByText("Already approved")).not.toBeInTheDocument();
    expect(screen.queryByText("Unstarted work")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open resume instructions for TASK-001" }));
    expect(openResume).toHaveBeenCalledWith(recover);

    render(<TaskActivity task={recover} checkpoints={[checkpoint]} resumeRequest={1}
      fetchDiff={vi.fn()} fetchPullRequest={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "Resume readiness" })).toHaveFocus();
    expect(screen.getByRole("button", { name: "Copy resume instruction" })).toBeVisible();
    expect(screen.getByText(/Call HiveMD's resume_task/)).toHaveTextContent(checkpoint.id);
  });

  it("reports clipboard failure and only shows success after a successful retry", async () => {
    const writeText = vi.fn()
      .mockRejectedValueOnce(new Error("Clipboard permission denied"))
      .mockResolvedValueOnce(undefined);
    vi.stubGlobal("navigator", Object.create(navigator, { clipboard: { value: { writeText } } }));
    render(<CopyButton text="npx -y hivemd@latest init" />);

    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    expect(await screen.findByRole("button", { name: "Retry copy" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Copy failed");
    expect(screen.queryByText("Copied", { exact: true })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Retry copy" }));
    expect(await screen.findByRole("button", { name: "Copied" })).toBeInTheDocument();
    expect(writeText).toHaveBeenLastCalledWith("npx -y hivemd@latest init");
  });

  it("strips unsafe XSS payloads in safeSetHTML while keeping allowed tags", async () => {
    const container = document.createElement("div");
    await safeSetHTML(
      container,
      `<p>Safe <a href="#node:auth-schema" class="hm-wikilink">[[auth-schema]]</a> <a href="javascript:alert(1)">bad</a></p><script>window.xss=1</script><img src="x" onerror="window.xss=2">`
    );

    expect(container.innerHTML).toContain("Safe");
    expect(container.innerHTML).toContain("hm-wikilink");
    expect(container.innerHTML).not.toContain("<script");
    expect(container.innerHTML).not.toContain("onerror");
    expect(container.innerHTML).not.toContain("javascript:");
  });

  it("renders the Landing Page with live app-frame and navigates to Dashboard", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));

    render(<App />);

    expect(
      screen.getByRole("heading", {
        name: /One Markdown workspace for your coding agents/i,
      })
    ).toBeInTheDocument();
    expect(screen.getAllByText("Codex")).toHaveLength(2);
    expect(screen.getAllByText("Gemini CLI")).toHaveLength(2);
    expect(screen.getAllByText("OpenCode")).toHaveLength(2);
    expect(
      screen.getByLabelText("HiveMD multi-agent blackboard architecture diagram")
    ).toBeInTheDocument();

    // Verify official agent logos render in the architecture diagram
    const archSvg = screen.getByLabelText(
      "HiveMD multi-agent blackboard architecture diagram"
    );
    expect(archSvg.querySelectorAll("svg")).toHaveLength(7);

    fireEvent.click(screen.getAllByRole("button", { name: /Open Dashboard/i })[0]!);

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Task Board" })
      ).toBeInTheDocument();
      expect(screen.getByText("TASK-042")).toBeInTheDocument();
    });
  });

  it("creates a task and submits a handoff from the inspector", async () => {
    await renderOfflineDashboard();

    // Open New Task dialog and create TASK-045
    fireEvent.click(screen.getByRole("button", { name: /New Task/i }));
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Verify Burmese error copy" },
    });
    fireEvent.change(screen.getByLabelText("Objective"), {
      target: { value: "Check Noto Sans Myanmar line-height on login errors." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create Task" }));

    await waitFor(() => {
      expect(
        screen.getByText("Verify Burmese error copy")
      ).toBeInTheDocument();
    });

    // Open TASK-044 in inspector and test inline Handoff
    fireEvent.click(screen.getByText("TASK-044"));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Handoff" })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "Handoff" }));
    fireEvent.change(screen.getByLabelText("Handoff Notes"), {
      target: { value: "Passing to Antigravity for final check." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send Handoff" }));
  });

  it("filters the board and opens a task in the graph", async () => {
    await renderOfflineDashboard();

    // Test custom DropdownSelect cluster filter
    const clusterTrigger = screen.getByRole("button", {
      name: "Filter by cluster",
    });
    fireEvent.click(clusterTrigger);
    expect(screen.getByRole("menu")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("menuitemradio", { name: "All clusters" }));

    // Test ContextMenu on TASK-042 via right-click and navigate to Graph
    const task42Btn = screen.getByRole("link", { name: "TASK-042" });
    fireEvent.contextMenu(task42Btn, { clientX: 120, clientY: 160 });
    expect(
      screen.getByRole("menu", { name: "Actions for TASK-042" })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("menuitem", { name: "Open in Graph" }));
    expect(
      screen.getByRole("heading", { name: "Wikilink Graph" })
    ).toBeInTheDocument();

    // Switch back to Board, then Graph, Agents & Logs, and Models views
    fireEvent.click(screen.getByRole("link", { name: "Board" }));
    expect(
      screen.getByRole("heading", { name: "Task Board" })
    ).toBeInTheDocument();

    // Test collapsible left sidebar
    fireEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));
    expect(
      screen.getByRole("button", { name: "Expand sidebar" })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Expand sidebar" }));
  });

  it("edits a note and toggles the vault tools", async () => {
    await renderOfflineDashboard();

    // Switch to Built-in Vault view, edit a note, and create a new note
    fireEvent.click(screen.getByRole("link", { name: "Vault" }));
    expect(
      screen.getByRole("heading", { name: "Markdown Vault" })
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getAllByText("auth-schema.md").length).toBeGreaterThan(0);
    });

    // Test vault tools: Quick Switcher, Outline, and Local Graph
    fireEvent.click(screen.getByRole("button", { name: "Quick Switcher" }));
    expect(
      screen.getByLabelText("Quick Switcher search")
    ).toBeInTheDocument();
    fireEvent.keyDown(screen.getByLabelText("Quick Switcher search"), {
      key: "Escape",
    });

    fireEvent.click(screen.getByRole("button", { name: "Outline" }));
    expect(screen.getByText(/Document Outline/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Local" }));
    expect(
      screen.getByLabelText("Local graph for auth-schema")
    ).toBeInTheDocument();

    const editor = screen.getByLabelText("Markdown content editor");
    fireEvent.change(editor, {
      target: { value: "# Updated Auth Schema\nAdded [[i18n-guide]]." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    // Test Auto-save toggle in status bar
    const autoSaveBtn = screen.getByRole("button", { name: /Auto-save:/i });
    expect(autoSaveBtn).toHaveTextContent("Auto-save: On");
    fireEvent.click(autoSaveBtn);
    expect(autoSaveBtn).toHaveTextContent("Auto-save: Off");
  });

  it("creates, searches and renames a note in the vault", async () => {
    await renderOfflineDashboard();
    fireEvent.click(screen.getByRole("link", { name: "Vault" }));
    await waitFor(() => {
      expect(screen.getAllByText("auth-schema.md").length).toBeGreaterThan(0);
    });

    fireEvent.click(screen.getByRole("button", { name: "Note" }));
    fireEvent.change(screen.getByLabelText("Filename"), {
      target: { value: "rate-limit.md" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create Note" }));
    await waitFor(() => {
      expect(screen.getAllByText("rate-limit.md").length).toBeGreaterThan(0);
    });

    // Test Full-Text Content Search tab in Vault
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    const contentSearch = screen.getByLabelText("Search vault content");
    fireEvent.change(contentSearch, { target: { value: "i18n-guide" } });
    await waitFor(() => {
      expect(screen.getAllByText(/L\d+:/).length).toBeGreaterThan(0);
    });
    fireEvent.click(screen.getByRole("button", { name: "Files" }));

    // Test Rename / Move context menu & dialog
    fireEvent.click(
      screen.getByRole("button", { name: "Actions for rate-limit.md" })
    );
    fireEvent.click(
      screen.getByRole("menuitem", { name: "Rename / Move..." })
    );
    fireEvent.change(screen.getByLabelText("New Filename"), {
      target: { value: "rate-limit-v2.md" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Rename Note" }));
    await waitFor(() => {
      expect(screen.getAllByText("rate-limit-v2.md").length).toBeGreaterThan(0);
    });
  });

  it("opens Graph, Agents & Logs, and Models from the dashboard navigation", async () => {
    await renderOfflineDashboard();

    const nav = screen.getByRole("navigation", { name: "Dashboard sections" });
    fireEvent.click(within(nav).getByRole("link", { name: "Graph" }));
    expect(
      screen.getByRole("heading", { name: "Wikilink Graph" })
    ).toBeInTheDocument();

    // Switch to Agents & Logs view
    fireEvent.click(screen.getByRole("link", { name: "Agents & Logs" }));
    expect(
      screen.getByRole("heading", { name: "Agents & Audit Logs" })
    ).toBeInTheDocument();
    expect(screen.getByText("Execution Audit Log")).toBeInTheDocument();

    // Switch to Models view
    fireEvent.click(screen.getByRole("link", { name: "Models" }));
    expect(
      screen.getByRole("heading", { name: "Model Auto-Tiering" })
    ).toBeInTheDocument();
    expect(screen.getByText("Tier 1 · Low")).toBeInTheDocument();
  });

  it("opens dashboard deep links and follows browser history", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));
    window.history.pushState({}, "", "/app/tasks/TASK-042");
    render(<App />);

    expect(await screen.findByRole("button", { name: "Close task inspector" })).toBeInTheDocument();
    const vault = screen.getByRole("link", { name: "Vault" });
    expect(vault).toHaveAttribute("href", "/app/vault");
    fireEvent.click(vault);
    expect(window.location.pathname).toBe("/app/vault");
    expect(screen.getByRole("heading", { name: "Markdown Vault" })).toBeInTheDocument();
    // Feed the location changes that browser Back and Forward emit.
    window.history.replaceState({}, "", "/app/tasks/TASK-042");
    fireEvent(window, new PopStateEvent("popstate"));
    expect(await screen.findByRole("button", { name: "Close task inspector" })).toBeInTheDocument();
    window.history.replaceState({}, "", "/app/vault");
    fireEvent(window, new PopStateEvent("popstate"));
    expect(await screen.findByRole("heading", { name: "Markdown Vault" })).toBeInTheDocument();
  });

  it("checks the selected checkpoint and distinguishes access from a missing branch", async () => {
    const task = { ...SAMPLE_TASKS[0]!, status: "ready" as const };
    const checkpoint = {
      id: "e2057313-0617-4c6b-86e9-ee81a373b02f",
      agentId: "agent-a", createdAt: "2026-12-19T12:00:00.000Z",
      stage: "testing" as const, summary: "Checkpoint", next_step: "Test",
      git: { commit_sha: "a".repeat(40), dirty: false, published_branch: "handoff/task" },
    };
    const fetchRemote = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({ status: "access_required", repository: "example/project", checkedAt: "2026-12-20T12:01:00.000Z", checkedBy: "agent-b" }))
      .mockResolvedValueOnce(Response.json({ status: "branch_missing", repository: "example/project", checkedAt: "2026-12-20T12:02:00.000Z", checkedBy: "agent-b" }))
      .mockResolvedValueOnce(Response.json({ status: "verified", repository: "example/project", checkedAt: "2026-12-20T12:03:00.000Z", checkedBy: "agent-b" }));
    render(<TaskActivity task={task} checkpoints={[checkpoint]} fetchDiff={vi.fn()} fetchPullRequest={vi.fn()} />);
    const verify = screen.getByRole("button", { name: "Verify remote commit" });

    fireEvent.click(verify);
    expect(await screen.findByText("Repository access needed")).toBeVisible();
    expect(fetchRemote).toHaveBeenCalledWith(`/api/tasks/${task.id}/checkpoints/${checkpoint.id}/remote`,
      expect.objectContaining({ method: "POST", cache: "no-store" }));
    fireEvent.click(verify);
    expect(await screen.findByText("Shared branch missing")).toBeVisible();
    fireEvent.click(verify);
    expect(await screen.findByText("Commit verified")).toBeVisible();
    expect(screen.getByText(/Remote checked/)).toHaveTextContent("agent-b");
  });

  it("includes checkpoint context and saved verification times in the handoff package", async () => {
    const task = { ...SAMPLE_TASKS[0]!, status: "ready" as const };
    const checkpoint = {
      id: "e2057313-0617-4c6b-86e9-ee81a373b02f", agentId: "agent-a", createdAt: "2026-12-19T12:00:00.000Z",
      stage: "testing" as const, summary: "Implemented the draft", next_step: "Rerun tests",
      context: { blocker: "CI unavailable", decisions: ["Keep current schema"], references: ["knowledge/schema.md#Fields"] },
      tests: [{ command: "pnpm test", exit_code: 1, summary: "One failure", ran_at: "2026-12-19T11:55:00.000Z" }, { command: "pnpm lint", exit_code: 0 }],
      git: { commit_sha: "a".repeat(40), dirty: false, published_branch: "handoff/task", changed_files: ["src/a.ts"], observed_at: "2026-12-19T11:59:00.000Z" },
      remoteVerification: { status: "verified" as const, repository: "example/project", checkedAt: "2026-12-20T12:03:00.000Z", checkedBy: "agent-b" },
    };
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", Object.create(navigator, { clipboard: { value: { writeText } } }));
    vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ status: "open", checkedAt: "2026-12-20T12:02:00.000Z" }));
    render(<TaskActivity task={task} checkpoints={[checkpoint]} scope={["src/**"]} pullRequests={[{ id: "pr-1", url: "https://github.com/example/project/pull/1", agentId: "agent-a", createdAt: "2026-12-20T12:00:00.000Z", snapshot: { status: "open", checkedAt: "2026-12-20T12:02:00.000Z" } }]} fetchDiff={vi.fn()} fetchPullRequest={vi.fn()} />);
    expect(screen.getByText("Commit verified")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Resume from checkpoint" }));
    expect(screen.getByText("Handoff package")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Copy resume instruction" }));
    await waitFor(() => expect(writeText).toHaveBeenCalled());
    const text = writeText.mock.calls[0]![0] as string;
    for (const value of [checkpoint.id, checkpoint.createdAt, checkpoint.summary, checkpoint.context.blocker, checkpoint.context.decisions[0], checkpoint.context.references[0], checkpoint.tests[0]!.command, checkpoint.tests[0]!.ran_at, checkpoint.git.changed_files[0], checkpoint.git.observed_at, checkpoint.remoteVerification.checkedAt, "agent-b", "src/**", "https://github.com/example/project/pull/1", "2026-12-20T12:02:00.000Z"]) expect(text).toContain(value);
    expect(text).toContain("run time not recorded");
    expect(text).toContain("recheck before editing");
  });

  it("keeps the previous check time when a recheck cannot be saved", async () => {
    const task = { ...SAMPLE_TASKS[0]!, status: "ready" as const };
    const checkpoint = {
      id: "e2057313-0617-4c6b-86e9-ee81a373b02f", agentId: "agent-a", createdAt: "2026-12-19T12:00:00.000Z",
      stage: "testing" as const, summary: "Saved", next_step: "Test", git: { commit_sha: "a".repeat(40), dirty: false, published_branch: "handoff/task" },
      remoteVerification: { status: "verified" as const, checkedAt: "2026-12-20T12:03:00.000Z", checkedBy: "agent-b" },
    };
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 403 }));
    render(<TaskActivity task={task} checkpoints={[checkpoint]} fetchDiff={vi.fn()} fetchPullRequest={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Verify remote commit" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Agent access is required");
    expect(screen.getByText("Commit verified")).toBeVisible();
    expect(screen.getByText(/Remote checked/)).toHaveTextContent("agent-b");
  });

  it("opens the task inspector when clicking anywhere on a Kanban card", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));
    window.history.pushState({}, "", "/app");

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText("TASK-042")).toBeInTheDocument();
    });

    const cardWrap = screen
      .getByRole("link", { name: "TASK-042" })
      .closest(".hm-task-card-wrap");
    const clickableCard = cardWrap?.firstElementChild as HTMLElement | null;
    expect(clickableCard).not.toBeNull();
    fireEvent.click(clickableCard!);

    await waitFor(() => {
      expect(screen.getByText("Markdown Source")).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Close task inspector" })
      ).toBeInTheDocument();
    });
  });

  it("does not flash sample items while initial live state is loading", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(
      () => new Promise(() => {})
    );
    window.history.pushState({}, "", "/app");

    render(<App />);

    expect(
      screen.getByRole("heading", { name: "Task Board" })
    ).toBeInTheDocument();
    expect(screen.queryByText("TASK-042")).not.toBeInTheDocument();
    expect(screen.getByText("Connecting...")).toBeInTheDocument();
  });

  it("toggles light/dark color-scheme meta and persists override", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));
    try {
      window.localStorage?.removeItem?.("color-scheme");
    } catch {
      // Ignore if localStorage is unavailable in Node test env
    }

    render(<App />);

    const toggleBtn = screen.getByRole("button", { name: "Switch to dark mode" });
    fireEvent.click(toggleBtn);

    const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
    expect(meta?.content).toBe("dark");
    expect(
      screen.getByRole("button", { name: "Switch to light mode" })
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Switch to light mode" }));
    expect(meta?.content).toBe("light dark");
  });

  it("does not invoke onClose when NativeDialog closes programmatically", () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <NativeDialog open={true} onClose={onClose} title="Sign In">
        <div>Body</div>
      </NativeDialog>
    );

    rerender(
      <NativeDialog open={false} onClose={onClose} title="Sign In">
        <div>Body</div>
      </NativeDialog>
    );

    expect(onClose).not.toHaveBeenCalled();
  });
});
