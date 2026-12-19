import { useCallback } from "react";
import type { WorkspaceRole, WorkspaceTokenItem } from "./types";

/** Workspace token management for team deployments (admin only). */
export function useHivemarkTokens() {
  const listWorkspaceTokens = useCallback(async (): Promise<
    WorkspaceTokenItem[]
  > => {
    const res = await fetch("/api/auth/tokens", {
      credentials: "same-origin",
    });
    if (!res.ok) {
      throw new Error("Failed to list workspace tokens");
    }
    const json = (await res.json()) as { tokens: WorkspaceTokenItem[] };
    return json.tokens;
  }, []);

  const createWorkspaceToken = useCallback(
    async (input: {
      name: string;
      role: WorkspaceRole;
      expiresInDays?: number | null;
    }): Promise<{ token: WorkspaceTokenItem; rawToken: string }> => {
      const res = await fetch("/api/auth/tokens", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const json = (await res.json().catch(() => ({}))) as {
        token?: WorkspaceTokenItem;
        rawToken?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok || !json.token || !json.rawToken) {
        throw new Error(
          json.message || json.error || "Failed to create workspace token"
        );
      }
      return { token: json.token, rawToken: json.rawToken };
    },
    []
  );

  const revokeWorkspaceToken = useCallback(async (id: string) => {
    const res = await fetch(`/api/auth/tokens/${encodeURIComponent(id)}`, {
      method: "DELETE",
      credentials: "same-origin",
    });
    if (!res.ok) {
      throw new Error("Failed to revoke workspace token");
    }
  }, []);

  return { listWorkspaceTokens, createWorkspaceToken, revokeWorkspaceToken };
}
