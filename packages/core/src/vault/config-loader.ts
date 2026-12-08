import { readFile } from "node:fs/promises";
import yaml from "js-yaml";
import { HivemarkConfigSchema, type HivemarkConfig } from "../types.js";
import { assertWithinVault } from "./path-guard.js";

export class ConfigLoaderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigLoaderError";
  }
}

/**
 * Loads `<vaultRoot>/.hivemark/config.yaml` safely using `JSON_SCHEMA`
 * and validates it against `HivemarkConfigSchema`.
 * Returns zero-config defaults when the file does not exist.
 */
export async function loadHivemarkConfig(
  vaultRoot: string
): Promise<HivemarkConfig> {
  const configPath = await assertWithinVault(vaultRoot, ".hivemark/config.yaml");

  let raw: string;
  try {
    raw = await readFile(configPath, "utf8");
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    if (err.code === "ENOENT") {
      return HivemarkConfigSchema.parse({});
    }
    throw error;
  }

  let loaded: unknown;
  try {
    loaded = yaml.load(raw, { schema: yaml.JSON_SCHEMA });
  } catch (error) {
    throw new ConfigLoaderError(
      `Invalid YAML in .hivemark/config.yaml: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }

  if (loaded === null || loaded === undefined) {
    return HivemarkConfigSchema.parse({});
  }

  if (typeof loaded !== "object" || Array.isArray(loaded)) {
    throw new ConfigLoaderError(".hivemark/config.yaml must be a YAML mapping");
  }

  const parsed = HivemarkConfigSchema.safeParse(loaded);
  if (!parsed.success) {
    throw new ConfigLoaderError(
      `Invalid .hivemark/config.yaml: ${parsed.error.issues
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; ")}`
    );
  }

  return parsed.data;
}
