import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import chokidar, { type FSWatcher } from "chokidar";
import {
  assertWithinVault,
  computeContentHash,
  extractTaskFrontmatterEdges,
  inferNodeType,
  normalizeSlug,
  parseMarkdownDocument,
  parseTaskDocument,
  toVaultRelPath,
  type EdgeType,
  type ParsedMarkdownDocument,
  type ParsedTaskDocument,
} from "@hivemark/core";
import type { HivemarkRepository } from "@hivemark/db";

const IGNORED_DIRS = new Set([
  ".hivemark",
  ".obsidian",
  ".git",
  "node_modules",
  "assets",
]);

export interface VaultSyncServiceOptions {
  vaultPath: string;
  workspaceId: string;
  repo: HivemarkRepository;
  onSynced?: (relPath: string) => void;
  onDeleted?: (relPath: string) => void;
  onError?: (err: Error, relPath?: string) => void;
}

export interface SyncFileResult {
  synced: boolean;
  skipped: boolean;
  relPath: string;
}

export interface SyncAllResult {
  scanned: number;
  synced: number;
  removed: number;
}

function isTaskDocument(
  doc: ParsedMarkdownDocument | ParsedTaskDocument
): doc is ParsedTaskDocument {
  return doc.nodeType === "task" && "task" in doc;
}

export function isIgnoredVaultPath(relPath: string): boolean {
  const normalized = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!normalized) return false;
  const segments = normalized.split("/");
  return segments.some((seg) => IGNORED_DIRS.has(seg));
}

function extractTaskIdFromEdgeTarget(targetSlug: string): string | null {
  const base = path.posix.basename(targetSlug);
  return /^task-\d+$/i.test(base) ? base.toUpperCase() : null;
}

export class VaultSyncService {
  private readonly vaultPath: string;
  private readonly workspaceId: string;
  private readonly repo: HivemarkRepository;
  private readonly onSynced?: (relPath: string) => void;
  private readonly onDeleted?: (relPath: string) => void;
  private readonly onError?: (err: Error, relPath?: string) => void;
  private watcher: FSWatcher | null = null;
  private readonly fileQueues = new Map<string, Promise<void>>();

  constructor(options: VaultSyncServiceOptions) {
    this.vaultPath = path.resolve(options.vaultPath);
    this.workspaceId = options.workspaceId;
    this.repo = options.repo;
    this.onSynced = options.onSynced;
    this.onDeleted = options.onDeleted;
    this.onError = options.onError;
  }

  private enqueueForRelPath(relPath: string, work: () => Promise<void>): void {
    const prev = this.fileQueues.get(relPath) ?? Promise.resolve();
    const next = prev
      .then(work)
      .catch((err) => {
        this.onError?.(err instanceof Error ? err : new Error(String(err)), relPath);
      })
      .finally(() => {
        if (this.fileQueues.get(relPath) === next) {
          this.fileQueues.delete(relPath);
        }
      });
    this.fileQueues.set(relPath, next);
  }

  private async collectMarkdownRelPaths(dirAbs: string): Promise<string[]> {
    const entries = await readdir(dirAbs, { withFileTypes: true });
    const results: string[] = [];

    for (const entry of entries) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      const fullPath = path.join(dirAbs, entry.name);
      if (entry.isDirectory()) {
        const nested = await this.collectMarkdownRelPaths(fullPath);
        results.push(...nested);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".md")) {
        results.push(toVaultRelPath(this.vaultPath, fullPath));
      }
    }

    return results.sort();
  }

  private parseFileContent(
    raw: string,
    relPath: string
  ): ParsedMarkdownDocument | ParsedTaskDocument {
    if (inferNodeType(relPath) === "task") {
      try {
        return parseTaskDocument(raw, relPath);
      } catch (error) {
        this.onError?.(
          error instanceof Error ? error : new Error(String(error)),
          relPath
        );
      }
    }
    return parseMarkdownDocument(raw, relPath);
  }

  private async syncParsedEdgesAndTask(
    nodeId: string,
    doc: ParsedMarkdownDocument | ParsedTaskDocument
  ): Promise<void> {
    const edgeList: Array<{
      targetSlug: string;
      edgeType: EdgeType;
      contextSnippet?: string | null;
    }> = doc.wikilinks.map((w) => ({
      targetSlug: w.targetSlug,
      edgeType: "wikilink",
      contextSnippet: w.contextSnippet,
    }));

    if (isTaskDocument(doc)) {
      const fmEdges = extractTaskFrontmatterEdges(doc.task);
      for (const e of fmEdges) {
        edgeList.push({
          targetSlug: e.targetSlug,
          edgeType: e.edgeType,
          contextSnippet: e.raw,
        });
      }

      const dependsOnTaskIds = fmEdges
        .filter((e) => e.edgeType === "depends_on")
        .map((e) => extractTaskIdFromEdgeTarget(e.targetSlug))
        .filter((id): id is string => id !== null);

      const clusterEdge = fmEdges.find((e) => e.edgeType === "cluster");
      const clusterSlug = clusterEdge
        ? normalizeSlug(clusterEdge.targetSlug)
        : null;

      await this.repo.upsertTaskFromMarkdown({
        workspaceId: this.workspaceId,
        id: doc.task.id,
        nodeId,
        title: doc.task.title,
        status: doc.task.status,
        complexity: doc.task.complexity,
        preferredModel: doc.task.preferred_model ?? null,
        resolvedModel: doc.task.resolved_model ?? null,
        clusterSlug,
        assignee: doc.task.assignee ?? null,
        dependsOnTaskIds,
        evidenceRequired: doc.task.evidence_required,
      });
    }

    await this.repo.replaceNodeEdges({
      workspaceId: this.workspaceId,
      sourceNodeId: nodeId,
      edges: edgeList,
    });
  }

  async syncFile(absOrRelPath: string): Promise<SyncFileResult> {
    const absPath = await assertWithinVault(this.vaultPath, absOrRelPath);
    const relPath = toVaultRelPath(this.vaultPath, absPath);

    if (isIgnoredVaultPath(relPath) || !relPath.toLowerCase().endsWith(".md")) {
      return { synced: false, skipped: true, relPath };
    }

    const [raw, fileStat] = await Promise.all([
      readFile(absPath, "utf8"),
      stat(absPath),
    ]);
    const contentHash = computeContentHash(raw);
    const existing = await this.repo.getNodeByRelPath(this.workspaceId, relPath);

    if (existing && existing.contentHash === contentHash) {
      return { synced: false, skipped: true, relPath };
    }

    const doc = this.parseFileContent(raw, relPath);
    const node = await this.repo.upsertNode({
      workspaceId: this.workspaceId,
      slug: doc.slug,
      relPath,
      nodeType: doc.nodeType,
      title: doc.title,
      contentHash,
      frontmatter: doc.frontmatter,
      wordCount: doc.wordCount,
      mtimeMs: Math.round(fileStat.mtimeMs),
    });

    await this.syncParsedEdgesAndTask(node.id, doc);
    this.onSynced?.(relPath);

    return { synced: true, skipped: false, relPath };
  }

  async syncAll(): Promise<SyncAllResult> {
    const rootAbs = await assertWithinVault(this.vaultPath, ".");
    const relPaths = await this.collectMarkdownRelPaths(rootAbs);
    const onDiskSet = new Set(relPaths);

    const parsedDocs: Array<{
      relPath: string;
      nodeId: string;
      doc: ParsedMarkdownDocument | ParsedTaskDocument;
      changed: boolean;
    }> = [];

    // Pass 1: Upsert all nodes first so real targets exist before edges are created
    for (const relPath of relPaths) {
      const absPath = await assertWithinVault(this.vaultPath, relPath);
      const [raw, fileStat] = await Promise.all([
        readFile(absPath, "utf8"),
        stat(absPath),
      ]);
      const contentHash = computeContentHash(raw);
      const existing = await this.repo.getNodeByRelPath(
        this.workspaceId,
        relPath
      );

      if (existing && existing.contentHash === contentHash) {
        parsedDocs.push({
          relPath,
          nodeId: existing.id,
          doc: this.parseFileContent(raw, relPath),
          changed: false,
        });
        continue;
      }

      const doc = this.parseFileContent(raw, relPath);
      const node = await this.repo.upsertNode({
        workspaceId: this.workspaceId,
        slug: doc.slug,
        relPath,
        nodeType: doc.nodeType,
        title: doc.title,
        contentHash,
        frontmatter: doc.frontmatter,
        wordCount: doc.wordCount,
        mtimeMs: Math.round(fileStat.mtimeMs),
      });

      parsedDocs.push({ relPath, nodeId: node.id, doc, changed: true });
    }

    // Pass 2: Sync edges and task state machines
    let synced = 0;
    for (const entry of parsedDocs) {
      if (!entry.changed) continue;
      await this.syncParsedEdgesAndTask(entry.nodeId, entry.doc);
      synced += 1;
    }

    // Pass 3: Remove stale non-phantom nodes deleted from disk
    let removed = 0;
    const dbNodes = await this.repo.listNodes(this.workspaceId);
    for (const dbNode of dbNodes) {
      if (dbNode.nodeType === "phantom") continue;
      if (!onDiskSet.has(dbNode.relPath)) {
        await this.repo.deleteNodeByRelPath(this.workspaceId, dbNode.relPath);
        removed += 1;
      }
    }

    return { scanned: relPaths.length, synced, removed };
  }

  async startWatching(): Promise<void> {
    if (this.watcher) return;

    const rootAbs = await assertWithinVault(this.vaultPath, ".");
    const watcher = chokidar.watch(rootAbs, {
      ignoreInitial: true,
      ignored: (filePath: string) => {
        const rel = toVaultRelPath(rootAbs, filePath);
        if (isIgnoredVaultPath(rel)) return true;
        return false;
      },
      awaitWriteFinish: {
        stabilityThreshold: 150,
        pollInterval: 50,
      },
    });

    const handleUpsert = (filePath: string) => {
      const relPath = toVaultRelPath(rootAbs, filePath);
      if (!relPath.toLowerCase().endsWith(".md") || isIgnoredVaultPath(relPath)) {
        return;
      }
      this.enqueueForRelPath(relPath, async () => {
        await this.syncFile(filePath);
      });
    };

    const handleDelete = (filePath: string) => {
      const relPath = toVaultRelPath(rootAbs, filePath);
      if (!relPath.toLowerCase().endsWith(".md") || isIgnoredVaultPath(relPath)) {
        return;
      }
      this.enqueueForRelPath(relPath, async () => {
        await this.repo.deleteNodeByRelPath(this.workspaceId, relPath);
        this.onDeleted?.(relPath);
      });
    };

    watcher.on("add", handleUpsert);
    watcher.on("change", handleUpsert);
    watcher.on("unlink", handleDelete);
    watcher.on("error", (err) => {
      this.onError?.(err instanceof Error ? err : new Error(String(err)));
    });

    await new Promise<void>((resolve) => {
      watcher.once("ready", () => resolve());
    });

    this.watcher = watcher;
  }

  async stop(): Promise<void> {
    if (this.watcher) {
      await this.watcher.close();
      this.watcher = null;
    }
    await Promise.allSettled(Array.from(this.fileQueues.values()));
  }
}
