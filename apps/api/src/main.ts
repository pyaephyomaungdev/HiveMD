import "reflect-metadata";
import { loadApiConfigFromEnv } from "./config.js";
import { createHivemarkApiApp } from "./create-app.js";

async function main(): Promise<void> {
  const config = loadApiConfigFromEnv();
  const app = await createHivemarkApiApp(config);
  await app.listen(config.port, config.host);

  console.error(
    `[hivemark-api] listening on http://${config.host}:${config.port} (auth=${config.authMode}, vault=${config.vaultPath})`
  );
}

main().catch((error) => {
  console.error("[hivemark-api] fatal:", error);
  process.exit(1);
});
