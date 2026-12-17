import { sql } from "drizzle-orm";
import { createDb, type DB } from "../src/db/client.js";
import { runMigrations } from "../src/migrate.js";
import { seed } from "../src/seed.js";

let db: DB | undefined;
export async function testDb(): Promise<DB> {
  if (!db) {
    db = createDb(process.env.TEST_DATABASE_URL);
    await runMigrations(db);
  }
  await db.execute(sql`TRUNCATE clicks, price_history, offers, products, categories, sources, stores, jobs, agent_runs, agents, activity_log, settings, api_costs, notifications RESTART IDENTITY CASCADE`);
  await seed(db);
  return db;
}
