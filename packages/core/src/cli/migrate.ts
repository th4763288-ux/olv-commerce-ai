import "dotenv/config";
import { createDb } from "../db/client.js";
import { runMigrations } from "../migrate.js";
import { seed } from "../seed.js";

const db = createDb();
await runMigrations(db);
await seed(db);
console.log("✔ Banco migrado e dados iniciais garantidos.");
await db.$sql.end();
