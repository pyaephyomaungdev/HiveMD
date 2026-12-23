import path from "node:path";
import type { HivemdRepository } from "./repository.js";
import { D1HivemdRepository } from "./d1/adapter.js";
import {
  HttpD1RestExecutor,
  WorkerD1BindingExecutor,
  parseD1ConnectionConfig,
  type D1DatabaseLike,
} from "./d1/client.js";
import { PostgresHivemdRepository } from "./pg/adapter.js";
import { SqliteHivemdRepository } from "./sqlite/adapter.js";

export interface CreateHivemdDbOptions {
  databaseUrl?: string;
  vaultPath?: string;
  sqlitePath?: string;
  d1Binding?: D1DatabaseLike;
  env?: Record<string, string | undefined>;
}

export async function createHivemdDb(
  options: CreateHivemdDbOptions
): Promise<HivemdRepository> {
  if (options.d1Binding) {
    const repo = new D1HivemdRepository(
      new WorkerD1BindingExecutor(options.d1Binding)
    );
    await repo.initialize();
    return repo;
  }

  const url = options.databaseUrl?.trim();
  if (url && (url.startsWith("postgres://") || url.startsWith("postgresql://"))) {
    const repo = new PostgresHivemdRepository(url);
    try {
      await repo.initialize();
    } catch (error) {
      await repo.close();
      throw error;
    }
    return repo;
  }

  const d1Config = parseD1ConnectionConfig(url, options.env);
  if (d1Config) {
    const repo = new D1HivemdRepository(new HttpD1RestExecutor(d1Config));
    await repo.initialize();
    return repo;
  }

  const dbPath =
    options.sqlitePath ??
    (options.vaultPath
      ? path.join(path.resolve(options.vaultPath), ".hivemark", "hivemark.db")
      : ":memory:");

  return new SqliteHivemdRepository(dbPath);
}
