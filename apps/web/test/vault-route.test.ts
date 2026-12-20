import { expect, it } from "vitest";
import { dashboardPath, parseDashboardRoute } from "@/lib/dashboard-route";

it("round trips a vault note and heading with reserved characters", () => {
  const route = { tab: "vault" as const, note: "knowledge/Auth notes.md", heading: "Tokens & sessions" };
  expect(parseDashboardRoute(dashboardPath(route))).toEqual(route);
});
