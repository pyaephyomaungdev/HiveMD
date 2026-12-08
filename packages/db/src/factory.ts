import path from "node:path";
import type { HivemarkRepository } from "./repository.js";
import { D1HivemarkRepository } from "./d1/adapter.js";
import {
  HttpD1RestExecutor,
  WorkerD1BindingExecutor,
  parseD1ConnectionConfig,
  type D1DatabaseLike,
} from "./d1/client.js";
import { PostgresHivemarkRepository } from "./pg/adapter.js";
import { SqliteHivemarkRepository } from "./sqlite/adapter.js";

export interface CreateHivemarkDbOptions {
  databaseUrl?: string;
  vaultPath?: string;
  sqlitePath?: string;
  d1Binding?: D1DatabaseLike;
  env?: Record<string, string | undefined>;
}

export async function createHivemarkDb(
  options: CreateHivemarkDbOptions
): Promise<HivemarkRepository> {
  if (options.d1Binding) {
    const repo = new D1HivemarkRepository(
      new WorkerD1BindingExecutor(options.d1Binding)
    );
    await repo.initialize();
    return repo;
  }

  const url = options.databaseUrl?.trim();
  if (url && (url.startsWith("postgres://") || url.startsWith("postgresql://"))) {
    return new PostgresHivemarkRepository(url);
  }

  const d1Config = parseD1ConnectionConfig(url, options.env);
  if (d1Config) {
    const repo = new D1HivemarkRepository(new HttpD1RestExecutor(d1Config));
    await repo.initialize();
    return repo;
  }

  const dbPath =
    options.sqlitePath ??
    (options.vaultPath
      ? path.join(path.resolve(options.vaultPath), ".hivemark", "hivemark.db")
      : ":memory:");

  return new SqliteHivemarkRepository(dbPath);
}
