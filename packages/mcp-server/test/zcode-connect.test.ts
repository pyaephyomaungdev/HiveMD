import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { connectIdes, detectInstalledIdes } from "../src/index.js";

let homeDir = "";
let vaultPath = "";

const file = (...parts: string[]) => path.join(homeDir, ...parts);
const read = (...parts: string[]) => JSON.parse(readFileSync(file(...parts), "utf8"));
function write(value: unknown, ...parts: string[]) {
  mkdirSync(path.dirname(file(...parts)), { recursive: true });
  writeFileSync(file(...parts), JSON.stringify(value), { mode: 0o600 });
}
const connect = (options: Partial<Parameters<typeof connectIdes>[0]> = {}) =>
  connectIdes({ targets: ["zcode"], vaultPath, homeDir, projectRoot: homeDir, ...options });
const entry = () => ({ type: "stdio", command: "npx", args: ["-y", "hivemd@latest", "--vault", vaultPath] });

beforeEach(() => {
  homeDir = mkdtempSync(path.join(os.tmpdir(), "hm-zcode-"));
  vaultPath = file("vault");
  mkdirSync(vaultPath);
});
afterEach(() => rmSync(homeDir, { recursive: true, force: true }));

describe("ZCode config", () => {
  it("adds the server to mcp.servers and keeps every other setting", async () => {
    const other = { type: "http", url: "https://example.com/mcp" };
    write({ theme: "dark", provider: { apiKey: "k" }, mcp: { enabled: true, servers: { other } } }, ".zcode", "cli", "config.json");
    const [result] = await connect();
    expect(result).toMatchObject({ action: "connected", backupPath: file(".zcode", "cli", "config.json.bak") });
    expect(read(".zcode", "cli", "config.json")).toEqual({
      theme: "dark", provider: { apiKey: "k" }, mcp: { enabled: true, servers: { other, hivemd: entry() } },
    });
    const detected = await detectInstalledIdes({ homeDir, projectRoot: homeDir });
    expect(detected.find((ide) => ide.id === "zcode" && ide.scope === "global")?.connected).toBe(true);
  });

  it("moves the entry an earlier version wrote, and leaves other servers in that file", async () => {
    write({ mcpServers: { hivemd: { command: "npx", args: ["old"] }, mine: { command: "x" } } }, ".zcode", "mcp.json");
    const [result] = await connect();
    expect(result!.migratedFrom).toBe(file(".zcode", "mcp.json"));
    expect(read(".zcode", "mcp.json")).toEqual({ mcpServers: { mine: { command: "x" } } });
    expect(read(".zcode", "mcp.json.bak").mcpServers.hivemd.args).toEqual(["old"]);
    expect(read(".zcode", "cli", "config.json").mcp.servers.hivemd).toEqual(entry());
    expect((await connect())[0]!.migratedFrom).toBeUndefined();
  });

  it("uses .agents/mcp.json when ZCode reads that, so its servers stay visible", async () => {
    write({ theme: "dark" }, ".zcode", "cli", "config.json");
    write({ mcpServers: { shared: { command: "x" } } }, ".agents", "mcp.json");
    await connect();
    expect(Object.keys(read(".agents", "mcp.json").mcpServers)).toEqual(["shared", "hivemd"]);
    expect(read(".zcode", "cli", "config.json")).toEqual({ theme: "dark" });
  });

  it("removes both the current and the earlier entry", async () => {
    write({ mcpServers: { hivemd: { command: "npx" } } }, ".zcode", "mcp.json");
    expect((await connect({ remove: true }))[0]!.action).toBe("removed");
    expect(read(".zcode", "mcp.json")).toEqual({ mcpServers: {} });
    await connect();
    expect((await connect({ remove: true }))[0]!.action).toBe("removed");
    expect(read(".zcode", "cli", "config.json")).toEqual({ mcp: { servers: {} } });
  });

  it("writes remote servers in ZCode's form and never touches an unreadable file", async () => {
    await connect({ remoteUrl: "https://team.example.com/api/mcp", token: "t" });
    expect(read(".zcode", "cli", "config.json").mcp.servers.hivemd).toEqual({
      type: "http", url: "https://team.example.com/api/mcp", headers: { Authorization: "Bearer t" },
    });
    writeFileSync(file(".zcode", "cli", "config.json"), "{ // comment\n}");
    await expect(connect()).rejects.toThrow();
    expect(readFileSync(file(".zcode", "cli", "config.json"), "utf8")).toBe("{ // comment\n}");
    expect(existsSync(file(".zcode", "mcp.json"))).toBe(false);
  });
});
