import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const cliDir = import.meta.dirname;
const repoRoot = path.resolve(cliDir, "../..");

async function loadEsbuild() {
  try {
    return await import("esbuild");
  } catch {
    const pnpmStore = path.join(repoRoot, "node_modules", ".pnpm");
    const match = readdirSync(pnpmStore)
      .filter((entry) => entry.startsWith("esbuild@"))
      .sort()
      .reverse()[0];
    if (!match) {
      throw new Error(
        "esbuild not found in node_modules. Run `pnpm install` at the repository root first."
      );
    }
    const esbuildEntry = path.join(
      pnpmStore,
      match,
      "node_modules",
      "esbuild",
      "lib",
      "main.js"
    );
    return import(pathToFileURL(esbuildEntry).href);
  }
}

/** npm shows the README away from the repository, so relative links would break. */
function absoluteLinks(markdown) {
  const repo = "pyaephyomaungdev/HiveMD";
  const toUrl = (target) =>
    /\.(png|svg)$/.test(target)
      ? `https://raw.githubusercontent.com/${repo}/main/${target}`
      : `https://github.com/${repo}/blob/main/${target}`;
  return markdown
    .replace(/\]\((?!https?:|#|mailto:)([^)\s]+)\)/g, (_, t) => `](${toUrl(t)})`)
    .replace(/\b(src|srcset|href)="(?!https?:|#)([^"]+)"/g, (_, a, t) => `${a}="${toUrl(t)}"`);
}

async function main() {
  const esbuild = await loadEsbuild();
  const distDir = path.join(cliDir, "dist");
  mkdirSync(distDir, { recursive: true });

  const outFile = path.join(distDir, "cli.js");

  await esbuild.build({
    entryPoints: [path.join(repoRoot, "packages/mcp-server/src/cli.ts")],
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node22",
    outfile: outFile,
    external: [
      "node:*",
      "@modelcontextprotocol/sdk",
      "@modelcontextprotocol/sdk/*",
      "chokidar",
      "drizzle-orm",
      "drizzle-orm/*",
      "js-yaml",
      "pg",
      "zod",
    ],
    alias: {
      "@hivemd/core": path.join(repoRoot, "packages/core/src/index.ts"),
      "@hivemd/db": path.join(repoRoot, "packages/db/src/index.ts"),
    },
    sourcemap: false,
    minify: false,
    logLevel: "info",
  });

  chmodSync(outFile, 0o755);

  const webDistSrc = path.join(repoRoot, "apps/web/dist");
  const webDistOut = path.join(distDir, "web");
  if (!existsSync(path.join(webDistSrc, "index.html"))) {
    throw new Error(
      `Web dashboard build not found at ${webDistSrc}. Build @hivemd/web first.`
    );
  }
  rmSync(webDistOut, { recursive: true, force: true });
  cpSync(webDistSrc, webDistOut, { recursive: true });

  copyFileSync(path.join(repoRoot, "LICENSE"), path.join(distDir, "LICENSE"));
  writeFileSync(
    path.join(distDir, "README.md"),
    absoluteLinks(readFileSync(path.join(repoRoot, "README.md"), "utf8")),
    "utf8"
  );

  const rootPkgPath = path.join(repoRoot, "package.json");
  const distPkgPath = path.join(distDir, "package.json");
  const rootPkg = existsSync(rootPkgPath)
    ? JSON.parse(readFileSync(rootPkgPath, "utf8"))
    : {};
  const pkgVersion =
    typeof rootPkg.version === "string" && rootPkg.version.trim()
      ? rootPkg.version.trim()
      : "0.2.0";

  const distPkg = {
    name: "hivemd",
    version: pkgVersion,
    description:
      "Local-first Markdown vault & multi-agent MCP coordinator for Antigravity, Claude Code, Codex, Cursor, Gemini CLI, OpenCode, and ZCode.",
    license: "MIT",
    type: "module",
    homepage: "https://hivemd.pyaephyomaung.dev",
    repository: {
      type: "git",
      url: "git+https://github.com/pyaephyomaungdev/HiveMD.git",
    },
    bugs: {
      url: "https://github.com/pyaephyomaungdev/HiveMD/issues",
    },
    keywords: [
      "hivemd",
      "mcp",
      "markdown",
      "vault",
      "ai-agents",
      "claude-code",
      "cursor",
      "antigravity",
      "codex",
      "gemini-cli",
      "opencode",
      "multi-agent",
      "sqlite",
    ],
    engines: {
      node: rootPkg.engines?.node ?? ">=22.13.0",
    },
    bin: {
      hivemd: "./cli.js",
    },
    files: ["cli.js", "README.md", "LICENSE", "web"],
    dependencies: {
      "@modelcontextprotocol/sdk": "^1.32.2",
      chokidar: "^4.0.3",
      "drizzle-orm": "^0.45.4",
      "js-yaml": "^4.1.1",
      pg: "^8.16.3",
      zod: "^4.3.6",
    },
  };
  writeFileSync(distPkgPath, `${JSON.stringify(distPkg, null, 2)}\n`, "utf8");

  console.log(`Built standalone npm package (+ web dashboard): ${outFile}`);
}

main().catch((err) => {
  console.error("Failed to build hivemd CLI bundle:", err);
  process.exit(1);
});
