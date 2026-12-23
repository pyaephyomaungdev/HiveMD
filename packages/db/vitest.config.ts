import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Several tests spawn git or node, or render whole pages. Leave room for
    // slow or busy machines.
    testTimeout: 30_000,
    hookTimeout: 30_000,
    environment: "node",
    include: ["test/**/*.test.ts"],
  },
});
