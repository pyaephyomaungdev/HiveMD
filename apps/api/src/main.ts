import "reflect-metadata";
import { applyLegacyProcessEnv } from "@hivemd/core";
import { loadApiConfigFromEnv } from "./config.js";
import { createHivemdApiApp } from "./create-app.js";

async function main(): Promise<void> {
  applyLegacyProcessEnv();
  const config = loadApiConfigFromEnv();
  const app = await createHivemdApiApp(config);
  await app.listen(config.port, config.host);

  console.error(
    `[hivemd-api] listening on http://${config.host}:${config.port} (auth=${config.authMode}, vault=${config.vaultPath})`
  );
}

main().catch((error) => {
  console.error("[hivemd-api] fatal:", error);
  process.exit(1);
});
