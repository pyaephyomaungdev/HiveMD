import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { afterEach } from "vitest";

// waitFor/findBy give up after 1s by default, too short on a busy machine.
configure({ asyncUtilTimeout: 10_000 });

afterEach(() => {
  cleanup();
});

// JSDOM does not implement HTMLDialogElement.showModal/close natively
if (typeof HTMLDialogElement !== "undefined") {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
}

// JSDOM does not implement ResizeObserver required by @radix-ui/react-scroll-area
if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

// App.tsx lazy-loads its pages with React.lazy. Without warming them here, the
// first test that renders a page pays for a cold transform of the whole page
// module graph inside its own timeout, which fails on cold CI runners.
await Promise.all([
  import("@/pages/DashboardPage"),
  import("@/pages/DocsPage"),
  import("@/pages/ChangelogPage"),
  import("@/pages/LegalPage"),
]);
