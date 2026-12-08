import { Inject } from "@nestjs/common";
import {
  WebSocketGateway,
  WebSocketServer,
  type OnGatewayConnection,
  type OnGatewayDisconnect,
} from "@nestjs/websockets";
import type { HivemarkRepository } from "@hivemark/db";
import type { Server, Socket } from "socket.io";
import { authenticateBearerToken } from "../auth/auth.guard.js";
import type { ApiConfig } from "../config.js";
import { API_CONFIG } from "../tokens.js";

export type HivemarkRealtimeEvent =
  | { type: "task.created"; taskId: string; status: string; title: string }
  | { type: "task.claimed"; taskId: string; agentId: string; model: string | null }
  | { type: "task.handed_off"; taskId: string; agentId: string; status: string }
  | { type: "task.completed"; taskId: string; agentId: string; unlockedTaskIds: string[] }
  | { type: "task.unlocked"; taskId: string; unlockedBy: string }
  | { type: "lock.released"; taskId: string; actorId: string }
  | { type: "vault.synced"; relPath: string }
  | { type: "vault.deleted"; relPath: string }
  | { type: "models.synced"; source: string; count: number };

@WebSocketGateway({
  namespace: "/events",
  cors: {
    origin: true,
    credentials: true,
  },
})
export class EventsGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  private server?: Server;

  private readonly connectedClients = new Set<string>();
  private repo?: HivemarkRepository;

  constructor(@Inject(API_CONFIG) private readonly config: ApiConfig) {}

  setRepository(repo: HivemarkRepository): void {
    this.repo = repo;
  }

  async handleConnection(client: Socket): Promise<void> {
    const origin = client.handshake.headers.origin;
    if (
      typeof origin === "string" &&
      origin.length > 0 &&
      !this.config.corsOrigins.includes(origin)
    ) {
      client.disconnect(true);
      return;
    }

    if (this.config.authMode !== "local") {
      const authToken =
        typeof client.handshake.auth?.token === "string"
          ? `Bearer ${client.handshake.auth.token}`
          : client.handshake.headers.authorization;
      const cookieHeader = client.handshake.headers.cookie;
      const cfHeader =
        typeof client.handshake.headers["cf-access-jwt-assertion"] === "string"
          ? client.handshake.headers["cf-access-jwt-assertion"]
          : undefined;

      const principal = await authenticateBearerToken(
        authToken,
        this.config,
        this.repo,
        cookieHeader,
        cfHeader
      );
      if (!principal) {
        client.disconnect(true);
        return;
      }
    }

    this.connectedClients.add(client.id);
  }

  handleDisconnect(client: Socket): void {
    this.connectedClients.delete(client.id);
  }

  getConnectedCount(): number {
    return this.connectedClients.size;
  }

  emitEvent(event: HivemarkRealtimeEvent): void {
    if (!this.server) return;
    const payload = {
      ...event,
      timestamp: new Date().toISOString(),
    };
    this.server.emit("hivemark:event", payload);
    this.server.emit(event.type, payload);
  }
}
