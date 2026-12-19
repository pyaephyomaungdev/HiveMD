import { useCallback } from "react";
import {
  readErrorMessage,
  type HivemarkActionContext,
} from "./hivemark-store";
import { SAMPLE_MARKDOWN_BY_SLUG, buildVaultTreeFromNodes } from "./sample-data";
import type {
  GraphNodeItem,
  VaultAssetResult,
  VaultRenameResult,
  VaultSearchMatch,
  VaultSearchResult,
} from "./types";

/**
 * Markdown vault actions: read, save, create, delete, folders, search,
 * rename/move (with [[wikilink]] rewrites) and image assets.
 */
export function useHivemarkVault({
  mode,
  nodes,
  demoFolders,
  loadLiveState,
  setNodes,
  setVaultTree,
  setDemoFolders,
}: HivemarkActionContext) {
  const fetchNodeMarkdown = useCallback(
    async (slug: string): Promise<string | null> => {
      if (mode === "live") {
        const res = await fetch(`/api/nodes/${encodeURIComponent(slug)}`);
        if (!res.ok) return null;
        const json = (await res.json()) as { content: string | null };
        return json.content;
      }
      return SAMPLE_MARKDOWN_BY_SLUG[slug.toLowerCase()] ?? null;
    },
    [mode]
  );

  const readVaultFile = useCallback(
    async (relPath: string): Promise<string> => {
      if (mode === "live") {
        const res = await fetch(
          `/api/vault/file?path=${encodeURIComponent(relPath)}`
        );
        const data = (await res.json().catch(() => ({}))) as {
          content?: string;
          message?: string;
          error?: string;
        };
        if (!res.ok || typeof data.content !== "string") {
          throw new Error(
            data.message || data.error || `Failed to read ${relPath}`
          );
        }
        return data.content;
      }
      const node = nodes.find((n) => n.relPath === relPath);
      const slug =
        node?.slug ??
        relPath.split("/").pop()?.replace(/\.md$/i, "").toLowerCase() ??
        "";
      return SAMPLE_MARKDOWN_BY_SLUG[slug] ?? "";
    },
    [mode, nodes]
  );

  const saveVaultFile = useCallback(
    async (relPath: string, content: string): Promise<void> => {
      if (mode === "live") {
        const res = await fetch("/api/vault/file", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ relPath, content }),
        });
        if (!res.ok) {
          throw new Error(await readErrorMessage(res, `Failed to save ${relPath}`));
        }
        await loadLiveState();
        return;
      }
      const slug =
        relPath.split("/").pop()?.replace(/\.md$/i, "").toLowerCase() ?? "";
      SAMPLE_MARKDOWN_BY_SLUG[slug] = content;
    },
    [loadLiveState, mode]
  );

  const createVaultFile = useCallback(
    async (relPath: string, content: string): Promise<void> => {
      if (mode === "live") {
        const res = await fetch("/api/vault/file", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ relPath, content }),
        });
        if (!res.ok) {
          throw new Error(await readErrorMessage(res, `Failed to create ${relPath}`));
        }
        await loadLiveState();
        return;
      }

      const normalized = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
      const slug =
        normalized.split("/").pop()?.replace(/\.md$/i, "").toLowerCase() ?? "";
      SAMPLE_MARKDOWN_BY_SLUG[slug] = content;
      const newNode: GraphNodeItem = {
        id: `node-${slug}-${Date.now()}`,
        workspaceId: "ws-local",
        slug,
        relPath: normalized,
        nodeType: normalized.startsWith("clusters/")
          ? "cluster"
          : normalized.startsWith("tasks/")
            ? "task"
            : "knowledge",
        title: slug,
        contentHash: String(Date.now()),
        wordCount: content.split(/\s+/).length,
      };
      const nextNodes = [...nodes, newNode];
      setNodes(nextNodes);
      setVaultTree(buildVaultTreeFromNodes(nextNodes, demoFolders));
    },
    [demoFolders, loadLiveState, mode, nodes]
  );

  const deleteVaultFile = useCallback(
    async (relPath: string): Promise<void> => {
      if (mode === "live") {
        const res = await fetch(
          `/api/vault/file?path=${encodeURIComponent(relPath)}`,
          { method: "DELETE" }
        );
        if (!res.ok) {
          throw new Error(await readErrorMessage(res, `Failed to delete ${relPath}`));
        }
        await loadLiveState();
        return;
      }
      const nextNodes = nodes.filter((n) => n.relPath !== relPath);
      setNodes(nextNodes);
      setVaultTree(buildVaultTreeFromNodes(nextNodes, demoFolders));
    },
    [demoFolders, loadLiveState, mode, nodes]
  );

  const createVaultFolder = useCallback(
    async (relPath: string): Promise<void> => {
      if (mode === "live") {
        const res = await fetch("/api/vault/folder", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ relPath }),
        });
        if (!res.ok) {
          throw new Error(
            await readErrorMessage(res, `Failed to create folder ${relPath}`)
          );
        }
        await loadLiveState();
        return;
      }
      const nextFolders = Array.from(new Set([...demoFolders, relPath]));
      setDemoFolders(nextFolders);
      setVaultTree(buildVaultTreeFromNodes(nodes, nextFolders));
    },
    [demoFolders, loadLiveState, mode, nodes]
  );

  const searchVaultContent = useCallback(
    async (query: string): Promise<VaultSearchResult[]> => {
      const q = query.trim().toLowerCase();
      if (!q) return [];
      if (mode === "live") {
        const res = await fetch(
          `/api/vault/search?q=${encodeURIComponent(query)}`
        );
        if (!res.ok) {
          throw new Error("Failed to search vault content");
        }
        const data = (await res.json()) as { results: VaultSearchResult[] };
        return data.results;
      }

      const results: VaultSearchResult[] = [];
      for (const node of nodes) {
        if (node.nodeType === "phantom") continue;
        const raw = SAMPLE_MARKDOWN_BY_SLUG[node.slug] ?? "";
        const lines = raw.split(/\r?\n/);
        const matches: VaultSearchMatch[] = [];
        for (let i = 0; i < lines.length; i += 1) {
          const lineText = lines[i] ?? "";
          if (lineText.toLowerCase().includes(q)) {
            matches.push({ line: i + 1, text: lineText.trim().slice(0, 160) });
            if (matches.length >= 5) break;
          }
        }
        if (
          matches.length > 0 ||
          node.relPath.toLowerCase().includes(q) ||
          node.title.toLowerCase().includes(q)
        ) {
          results.push({
            relPath: node.relPath,
            slug: node.slug,
            title: node.title,
            nodeType: node.nodeType,
            matches,
          });
        }
      }
      return results;
    },
    [mode, nodes]
  );

  const renameVaultFile = useCallback(
    async (
      fromRelPath: string,
      toRelPath: string
    ): Promise<VaultRenameResult> => {
      if (mode === "live") {
        const res = await fetch("/api/vault/rename", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ fromRelPath, toRelPath }),
        });
        const data = (await res.json().catch(() => ({}))) as VaultRenameResult & {
          message?: string;
          error?: string;
        };
        if (!res.ok) {
          throw new Error(
            data.message || data.error || "Failed to rename vault file"
          );
        }
        await loadLiveState();
        return data;
      }

      const normalizedFrom = fromRelPath.replace(/\\/g, "/").replace(/^\/+/, "");
      const normalizedTo = toRelPath.replace(/\\/g, "/").replace(/^\/+/, "");
      const oldSlug =
        normalizedFrom.split("/").pop()?.replace(/\.md$/i, "").toLowerCase() ??
        "";
      const newSlug =
        normalizedTo.split("/").pop()?.replace(/\.md$/i, "").toLowerCase() ??
        "";

      if (oldSlug && newSlug && oldSlug !== newSlug) {
        const existingBody = SAMPLE_MARKDOWN_BY_SLUG[oldSlug];
        if (existingBody !== undefined) {
          delete SAMPLE_MARKDOWN_BY_SLUG[oldSlug];
          SAMPLE_MARKDOWN_BY_SLUG[newSlug] = existingBody;
        }
      }

      const updatedFiles: string[] = [];
      if (oldSlug !== newSlug) {
        for (const node of nodes) {
          if (node.nodeType === "phantom") continue;
          const slugKey = node.relPath === normalizedFrom ? newSlug : node.slug;
          const body = SAMPLE_MARKDOWN_BY_SLUG[slugKey];
          if (!body) continue;
          let changed = false;
          const rewritten = body.replace(
            /\[\[([^[\]\r\n]+)\]\]/g,
            (full, inner: string) => {
              const [targetAndHeading, aliasPart] = inner.split("|");
              const [targetPart, headingPart] = (targetAndHeading ?? "").split(
                "#"
              );
              const clean = (targetPart ?? "")
                .trim()
                .replace(/\.md$/i, "")
                .toLowerCase();
              if (clean !== oldSlug) return full;
              changed = true;
              const headingSuffix =
                headingPart !== undefined ? `#${headingPart}` : "";
              const aliasSuffix =
                aliasPart !== undefined ? `|${aliasPart}` : "";
              return `[[${newSlug}${headingSuffix}${aliasSuffix}]]`;
            }
          );
          if (changed) {
            SAMPLE_MARKDOWN_BY_SLUG[slugKey] = rewritten;
            updatedFiles.push(
              node.relPath === normalizedFrom ? normalizedTo : node.relPath
            );
          }
        }
      }

      const nextNodes = nodes.map((n) =>
        n.relPath === normalizedFrom
          ? {
              ...n,
              relPath: normalizedTo,
              slug: newSlug || n.slug,
              title: newSlug || n.title,
            }
          : n
      );
      setNodes(nextNodes);
      setVaultTree(buildVaultTreeFromNodes(nextNodes, demoFolders));

      return {
        fromRelPath: normalizedFrom,
        toRelPath: normalizedTo,
        oldSlug,
        newSlug,
        updatedFiles,
      };
    },
    [demoFolders, loadLiveState, mode, nodes]
  );

  const uploadVaultAsset = useCallback(
    async (
      filename: string,
      mimeType: string,
      dataBase64: string
    ): Promise<VaultAssetResult> => {
      if (mode === "live") {
        const res = await fetch("/api/vault/asset", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ filename, mimeType, dataBase64 }),
        });
        const data = (await res.json().catch(() => ({}))) as VaultAssetResult & {
          message?: string;
          error?: string;
        };
        if (!res.ok) {
          throw new Error(
            data.message || data.error || "Failed to upload image asset"
          );
        }
        return data;
      }

      const stripped = dataBase64.replace(
        /^data:image\/[a-z0-9.+-]+;base64,/i,
        ""
      );
      const relPath = `assets/${Date.now()}-${filename.replace(/[^a-z0-9._-]+/gi, "-")}`;
      return {
        relPath,
        url: `data:${mimeType};base64,${stripped}`,
        mimeType,
        sizeBytes: Math.floor((stripped.length * 3) / 4),
      };
    },
    [mode]
  );

  return {
    fetchNodeMarkdown,
    readVaultFile,
    saveVaultFile,
    createVaultFile,
    deleteVaultFile,
    createVaultFolder,
    searchVaultContent,
    renameVaultFile,
    uploadVaultAsset,
  };
}
