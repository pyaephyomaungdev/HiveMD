import { Inject } from "@nestjs/common";
import {
  WebSocketGateway,
  WebSocketServer,
  type OnGatewayConnection,
  type OnGatewayDisconnect,
  type OnGatewayInit,
} from "@nestjs/websockets";
import type { HivemarkRepository } from "@hivemark/db";
import type { Server, Socket } from "socket.io";
import { authenticateBearerToken } from "../auth/auth.guard.js";
import type { ApiConfig } from "../config.js";
import { API_CONFIG } from "../tokens.js";

export type HivemarkRealtimeEvent =
  | { type: "task.created"; taskId: string; status: string; title: string }
  | { type: "task.claimed"; taskId: string; agentId: string; model: string | null }
  | { type: "task.progress" | "task.pull_request_linked"; taskId: string; agentId: string }
  | { type: "task.handed_off"; taskId: string; agentId: string; status: string }
  | { type: "task.completed"; taskId: string; agentId: string; unlockedTaskIds: string[] }
  | { type: "task.unlocked"; taskId: string; unlockedBy: string }
  | { type: "lock.released"; taskId: string; actorId: string }
  | { type: "lease.renewed"; taskId: string; agentId: string; leaseExpiresAt: string | null }
  | { type: "vault.synced"; relPath: string }
  | { type: "vault.deleted"; relPath: string }
  | { type: "models.synced"; source: string; count: number };

function getAllowedWsOrigins(): string[] {
  const raw = process.env.HIVEMARK_CORS_ORIGINS?.trim();
  if (raw) {
    return raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  const port = process.env.HIVEMARK_API_PORT?.trim() || "4310";
  return [
    `http://localhost:${port}`,
    `http://127.0.0.1:${port}`,
    `http://hivemd.localhost:${port}`,
    "http://localhost:5173",
    "http://127.0.0.1:5173",
  ];
}

@WebSocketGateway({
  namespace: "/events",
  cors: {
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void
    ) => {
      if (!origin || getAllowedWsOrigins().includes(origin)) {
        callback(null, true);
      } else {
        callback(null, false);
      }
    },
    credentials: true,
  },
})
export class EventsGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  private server?: Server;

  private readonly connectedClients = new Set<string>();
  private repo?: HivemarkRepository;

  constructor(@Inject(API_CONFIG) private readonly config: ApiConfig) {}

  setRepository(repo: HivemarkRepository): void {
    this.repo = repo;
  }

  afterInit(server: Server): void {
    server.use((client, next) => {
      void this.authorizeSocket(client)
        .then((allowed) => {
          if (allowed) {
            next();
          } else {
            next(new Error("Unauthorized WebSocket connection"));
          }
        })
        .catch(() => next(new Error("Unauthorized WebSocket connection")));
    });
  }

  private async authorizeSocket(client: Socket): Promise<boolean> {
    const origin = client.handshake.headers.origin;
    if (
      typeof origin === "string" &&
      origin.length > 0 &&
      !this.config.corsOrigins.includes(origin)
    ) {
      return false;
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
        return false;
      }
    }

    return true;
  }

  handleConnection(client: Socket): void {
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
