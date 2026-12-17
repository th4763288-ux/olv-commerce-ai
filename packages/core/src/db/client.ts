import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import * as schema from "./schema.js";

export type DB = ReturnType<typeof createDb>;

export function createDb(url = process.env.DATABASE_URL) {
  if (!url) throw new Error("DATABASE_URL não definido. Copie .env.example para .env.");
  // prepare:false é necessário para o pooler do Supabase (modo transaction).
  const sql = postgres(url, { max: Number(process.env.DB_POOL_MAX ?? 5), prepare: false, onnotice: () => {} });
  return Object.assign(drizzle(sql, { schema }), { $sql: sql });
}

let shared: DB | undefined;
export function getDb(): DB {
  shared ??= createDb();
  return shared;
}
