import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "@/App";
import { CHANGELOG, formatReleaseDate, splitInlineCode } from "@/data/changelog";

afterEach(() => {
  window.history.pushState({}, "", "/");
});

describe("changelog", () => {
  it("lists every release once, newest first", () => {
    const versions = CHANGELOG.map((release) => release.version);
    expect(new Set(versions).size).toBe(versions.length);
    expect(versions.slice(0, 3)).toEqual(["unreleased", "0.2.0", "0.1.12"]);

    const tagged = CHANGELOG.filter((release) => release.date);
    const dates = tagged.map((release) => release.date!);
    expect([...dates].sort().reverse()).toEqual(dates);
    for (const release of CHANGELOG) {
      expect(release.changes.length).toBeGreaterThan(0);
    }
  });

  it("splits backtick code spans and formats dates", () => {
    expect(splitInlineCode("Run `hivemd update` now")).toEqual([
      { code: false, value: "Run " },
      { code: true, value: "hivemd update" },
      { code: false, value: " now" },
    ]);
    expect(formatReleaseDate("2026-12-09")).toBe("Dec 9, 2026");
    expect(formatReleaseDate(null)).toBe("Not tagged yet");
  });

  it("renders the /changelog route", async () => {
    window.history.pushState({}, "", "/changelog");
    render(<App />);

    const title = await screen.findByRole("heading", { level: 1, name: "Changelog" });
    expect(screen.getByRole("region", { name: "Page content" })).toContainElement(title);
    expect(
      screen.getByRole("heading", { name: "Path locks, task worktrees and safer self-update" })
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "v0.1.10" })).toHaveAttribute("href", "#v0.1.10");

    const header = screen.getByRole("banner");
    expect(header).toHaveClass("fixed", "top-0");
    expect(screen.getByRole("region", { name: "Page content" })).not.toContainElement(header);
    const navigation = within(header).getByRole("navigation", { name: "Site navigation" });
    expect(within(navigation).getByRole("link", { name: "Changelog" })).toHaveAttribute("aria-current", "page");
    fireEvent.click(within(navigation).getByRole("link", { name: "Docs" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Documentation" })).toBeInTheDocument();
    expect(screen.getByRole("banner")).toHaveClass("fixed", "top-0");
  });
});
