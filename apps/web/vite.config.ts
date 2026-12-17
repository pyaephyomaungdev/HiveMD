import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
    },
  },
  server: {
    port: 5173,
    allowedHosts: ["localhost", "127.0.0.1", "hivemd.localhost", "hivemd.local"],
    proxy: {
      "/api": {
        target: "http://127.0.0.1:4310",
        changeOrigin: true,
      },
      "/socket.io": {
        target: "http://127.0.0.1:4310",
        ws: true,
        changeOrigin: true,
      },
    },
  },
});
