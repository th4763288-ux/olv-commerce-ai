import { migrate } from "drizzle-orm/postgres-js/migrator";
import { fileURLToPath } from "node:url";
import path from "node:path";
import type { DB } from "./db/client.js";

export const MIGRATIONS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../drizzle");
export async function runMigrations(db: DB) {
  await migrate(db, { migrationsFolder: MIGRATIONS_DIR });
}
