import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { ConfigLoaderError, loadHivemarkConfig } from "../src/index.js";

const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((d) => rm(d, { recursive: true, force: true }))
  );
});

describe("config-loader", () => {
  it("loads templates/sample-vault/.hivemark/config.yaml", async () => {
    const repoRoot = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "../../.."
    );
    const sampleVault = path.join(repoRoot, "templates", "sample-vault");
    const cfg = await loadHivemarkConfig(sampleVault);

    expect(cfg.version).toBe(1);
    expect(cfg.lease_ttl_minutes).toBe(30);
    expect(cfg.default_evidence).toEqual(["git_commit", "test_output"]);
    expect(cfg.model_tiers).toEqual({
      low_max_input_per_m: 1.0,
      medium_max_input_per_m: 5.0,
    });
  });

  it("returns zero-config defaults when .hivemark/config.yaml is missing", async () => {
    const vault = await makeTempDir("hm-cfg-empty-");
    const cfg = await loadHivemarkConfig(vault);
    expect(cfg.lease_ttl_minutes).toBe(30);
    expect(cfg.model_tiers.low_max_input_per_m).toBe(1.0);
  });

  it("rejects invalid config values", async () => {
    const vault = await makeTempDir("hm-cfg-bad-");
    await mkdir(path.join(vault, ".hivemark"), { recursive: true });
    await writeFile(
      path.join(vault, ".hivemark", "config.yaml"),
      "lease_ttl_minutes: -5\n",
      "utf8"
    );

    await expect(loadHivemarkConfig(vault)).rejects.toThrow(ConfigLoaderError);
  });
});
