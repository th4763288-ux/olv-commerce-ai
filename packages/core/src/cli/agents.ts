import "dotenv/config";
import { createDb } from "../db/client.js";
import { runForever, runOnce } from "../runner.js";

const mode = process.argv[2] ?? "once";
const db = createDb();
if (mode === "forever") {
  console.log("Worker contínuo iniciado (Ctrl+C para parar).");
  await runForever(db);
} else {
  const r = await runOnce(db, { maxMs: Number(process.env.RUN_MAX_MS ?? 8 * 60_000) });
  console.log("Ciclo concluído:", JSON.stringify(r));
  if (r.dead > 0) process.exitCode = 1;
}
await db.$sql.end();
