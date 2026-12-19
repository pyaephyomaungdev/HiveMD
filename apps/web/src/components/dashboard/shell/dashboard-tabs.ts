import { Activity, BookOpen, Cpu, Kanban, Network } from "lucide-react";

export type DashboardTab = "board" | "vault" | "graph" | "agents" | "models";

export const TAB_LABELS: Record<DashboardTab, string> = {
  board: "Task Board",
  vault: "Markdown Vault",
  graph: "Wikilink Graph",
  agents: "Agents & Audit Logs",
  models: "Model Auto-Tiering",
};

export const DASHBOARD_NAV_ITEMS = [
  { id: "board" as const, label: "Board", icon: Kanban },
  { id: "vault" as const, label: "Vault", icon: BookOpen },
  { id: "graph" as const, label: "Graph", icon: Network },
  { id: "agents" as const, label: "Agents & Logs", icon: Activity },
  { id: "models" as const, label: "Models", icon: Cpu },
];

/** id of the view heading that view transitions and focus target. */
export const DASHBOARD_HEADING_ID = "dashboard-view-heading";
