import { readFile } from "node:fs/promises";
import {
  Controller,
  Get,
  Inject,
  NotFoundException,
  Param,
  Query,
} from "@nestjs/common";
import { assertWithinVault, normalizeSlug } from "@hivemark/core";
import { HivemarkRuntime } from "../hivemark/hivemark.provider.js";

@Controller("api")
export class GraphController {
  constructor(
    @Inject(HivemarkRuntime) private readonly runtime: HivemarkRuntime
  ) {}

  @Get("graph")
  async getFullGraph() {
    const repo = this.runtime.service.getRepository();
    const workspace = this.runtime.service.getWorkspace();

    const [nodes, edges, tasks] = await Promise.all([
      repo.listNodes(workspace.id),
      repo.listEdges(workspace.id),
      repo.listTasks(workspace.id),
    ]);

    const clusters = nodes.filter((n) => n.nodeType === "cluster");
    return { nodes, edges, clusters, tasks };
  }

  @Get("graph/subgraph/:taskId")
  async getSubgraph(
    @Param("taskId") taskId: string,
    @Query("depth") depthRaw?: string,
    @Query("maxNodes") maxNodesRaw?: string,
    @Query("maxChars") maxCharsRaw?: string
  ) {
    const depth = depthRaw === "2" ? 2 : 1;
    const maxNodes = maxNodesRaw ? Number.parseInt(maxNodesRaw, 10) : 25;
    const maxChars = maxCharsRaw ? Number.parseInt(maxCharsRaw, 10) : 24000;

    return this.runtime.service.getGraphContext({
      taskId,
      depth,
      maxNodes: Number.isFinite(maxNodes) && maxNodes > 0 ? maxNodes : 25,
      maxChars: Number.isFinite(maxChars) && maxChars > 0 ? maxChars : 24000,
    });
  }

  @Get("nodes/:slug")
  async getNodeContent(@Param("slug") slug: string) {
    const repo = this.runtime.service.getRepository();
    const workspace = this.runtime.service.getWorkspace();
    const node = await repo.getNodeBySlug(workspace.id, normalizeSlug(slug));
    if (!node) {
      throw new NotFoundException(`Node not found: ${slug}`);
    }

    if (node.nodeType === "phantom") {
      return { node, content: null };
    }

    const absPath = await assertWithinVault(
      this.runtime.service.vaultPath,
      node.relPath
    );
    const content = await readFile(absPath, "utf8");
    return { node, content };
  }
}
