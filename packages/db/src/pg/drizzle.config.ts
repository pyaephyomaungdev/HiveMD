import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: "./src/pg/schema.ts",
  out: "./migrations/pg",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "postgresql://hivemark:hivemark@localhost:5432/hivemark",
  },
});
