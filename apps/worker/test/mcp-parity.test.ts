import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { MCP_TOOLS } from "@hivemd/core";
import { createHivemdMcpServer, type HivemdService } from "@hivemd/mcp-server";
import { describe, expect, it } from "vitest";
import type { CloudHivemdService } from "../src/cloud-vault.js";
import { createWorkerMcpServer } from "../src/index.js";

async function listTools(server: McpServer) {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: "parity-test", version: "0.0.0" });
  await client.connect(clientTransport);
  try {
    const { tools } = await client.listTools();
    return new Map(tools.map((tool) => [tool.name, tool]));
  } finally {
    await client.close();
    await server.close();
  }
}

describe("MCP tools on the local server and the Worker", () => {
  it("have the same names, input schemas and descriptions", async () => {
    // Listing tools never calls the service, so empty stand-ins are enough.
    const local = await listTools(createHivemdMcpServer({} as HivemdService));
    const worker = await listTools(
      createWorkerMcpServer({} as CloudHivemdService, false, "test")
    );

    const names = Object.keys(MCP_TOOLS).sort();
    expect([...local.keys()].sort()).toEqual(names);
    expect([...worker.keys()].sort()).toEqual(names);

    for (const [name, definition] of Object.entries(MCP_TOOLS)) {
      const localSchema = structuredClone(local.get(name)!.inputSchema);
      if (name === "claim_next_task") {
        // The only local-only input: the Worker has no checkout.
        expect(localSchema.properties).toHaveProperty("worktree");
        delete localSchema.properties!.worktree;
      }
      expect(localSchema, name).toEqual(worker.get(name)!.inputSchema);
      expect(worker.get(name)!.description).toBe(definition.description);
      expect(local.get(name)!.description).toContain(definition.description);
    }
  });
});
