import "dotenv/config";
import { createDb } from "../db/client.js";
import { seed } from "../seed.js";

const db = createDb();
await seed(db);
console.log("✔ Dados iniciais garantidos.");
await db.$sql.end();
