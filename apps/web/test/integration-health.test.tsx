import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { IntegrationHealth } from "@/components/dashboard/IntegrationHealth";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("shows actual integration checks and guides setup without claiming delivery was tested", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ platform: "cloudflare", repository: { configured: true, access: "error" }, webhook: { configured: true, lastReceivedAt: null }, recovery: { configured: false, lastStatus: null, lastCheckedAt: null }, push: { configured: false }, checkedAt: "2026-12-20T00:00:00.000Z" })));
  render(<IntegrationHealth live />);
  fireEvent.click(screen.getByText("Integration health & setup"));
  expect(await screen.findByText(/Access check failed/)).toBeVisible();
  expect(screen.getByText(/Configured means settings are present/)).toBeVisible();
  fireEvent.click(screen.getByText("Setup guide"));
  expect(screen.getByText(/HIVEMD_GITHUB_WEBHOOK_SECRET/)).toBeVisible();
});

it("explains local-server limitations", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 404 })));
  render(<IntegrationHealth live />);
  fireEvent.click(screen.getByText("Integration health & setup"));
  expect(await screen.findByText(/Local webhook and background push are not supported/)).toBeVisible();
});
