#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const repoRoot = path.resolve(import.meta.dirname, "..");
const skipWebBuild = process.argv.includes("--skip-web-build");

function run(cmd, args, cwd = repoRoot) {
  const res = spawnSync(cmd, args, {
    cwd,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

function runCapture(cmd, args, cwd = repoRoot) {
  const res = spawnSync(cmd, args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
    shell: process.platform === "win32",
  });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
  return res.stdout.trim();
}

if (!skipWebBuild) {
  console.log("Building @hivemark/web dashboard...");
  run("pnpm", ["--filter", "@hivemark/web", "build"]);
}

console.log("Building standalone CLI npm bundle...");
run("node", [path.join(repoRoot, "packages/cli/build.mjs")]);

const packDir = os.tmpdir();
const distDir = path.join(repoRoot, "packages/cli/dist");
const tgzName = runCapture("npm", [
  "pack",
  distDir,
  "--pack-destination",
  packDir,
])
  .split(/\r?\n/)
  .filter(Boolean)
  .pop();

if (!tgzName) {
  console.error("Failed to determine packed tarball filename.");
  process.exit(1);
}

const tgzPath = path.join(packDir, tgzName);
try {
  console.log(`Installing ${tgzName} globally via npm...`);
  run("npm", ["install", "-g", tgzPath]);
} finally {
  rmSync(tgzPath, { force: true });
}

console.log(
  "Global `hivemd` updated from local build. Restart any running `hivemd run web` server to apply."
);
