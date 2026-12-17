import { and, eq, isNull, lt, or, sql } from "drizzle-orm";
import type { DB } from "./db/client.js";
import { agents } from "./db/schema.js";
import { AGENTS, runAgent } from "./agents/index.js";
import { claimNext, completeJob, enqueue, failJob, recoverStale } from "./queue.js";
import { getSetting } from "./lib/settings.js";
import { logActivity } from "./lib/log.js";
import { notify } from "./lib/notify.js";

/** Coloca na fila os agentes ativos cujo intervalo já passou. */
export async function enqueueDueAgents(db: DB, now = new Date()) {
  const ids = AGENTS.filter((a) => a.implemented).map((a) => a.id);
  const due = await db.select().from(agents).where(and(
    eq(agents.enabled, true), eq(agents.implemented, true),
    or(isNull(agents.lastEnqueuedAt), lt(agents.lastEnqueuedAt, sql`${now.toISOString()}::timestamptz - (${agents.intervalMinutes} * interval '1 minute')`)),
  ));
  const queued: string[] = [];
  for (const a of due) {
    if (!ids.includes(a.id)) continue;
    const bucket = Math.floor(now.getTime() / (a.intervalMinutes * 60_000));
    const job = await enqueue(db, `agent:${a.id}`, {}, { dedupeKey: `agent:${a.id}:${bucket}` });
    await db.update(agents).set({ lastEnqueuedAt: now }).where(eq(agents.id, a.id));
    if (job) queued.push(a.id);
  }
  return queued;
}

export async function processJob(db: DB, job: { id: number; type: string }, fetchImpl: typeof fetch = fetch) {
  if (job.type.startsWith("agent:")) return runAgent(db, job.type.slice(6), job.id, fetchImpl);
  throw new Error(`Tipo de tarefa desconhecido: ${job.type}`);
}

export interface RunOnceResult { killSwitch: boolean; recovered: number; enqueued: string[]; processed: number; failed: number; dead: number }

/**
 * Um "ciclo" completo: usado pelo GitHub Actions (custo zero) ou em loop por um worker sempre ligado.
 * Recupera tarefas travadas → agenda agentes vencidos → processa a fila até esvaziar ou estourar o tempo.
 */
export async function runOnce(db: DB, opts: { maxMs?: number; fetchImpl?: typeof fetch } = {}): Promise<RunOnceResult> {
  const deadline = Date.now() + (opts.maxMs ?? 8 * 60_000);
  const out: RunOnceResult = { killSwitch: false, recovered: 0, enqueued: [], processed: 0, failed: 0, dead: 0 };
  if (await getSetting(db, "kill_switch")) { out.killSwitch = true; return out; }
  out.recovered = await recoverStale(db);
  out.enqueued = await enqueueDueAgents(db);
  while (Date.now() < deadline) {
    if (await getSetting(db, "kill_switch")) { out.killSwitch = true; break; }
    const job = await claimNext(db);
    if (!job) break;
    try {
      const result = await processJob(db, job, opts.fetchImpl);
      await completeJob(db, job.id, (result ?? {}) as Record<string, unknown>);
      out.processed++;
    } catch (e) {
      const msg = (e as Error).message;
      const outcome = await failJob(db, job, msg);
      out.failed++;
      if (outcome === "dead") {
        out.dead++;
        await logActivity(db, { actor: "sistema", action: "job.dead", level: "error", entity: "job", entityId: job.id, message: `${job.type} falhou ${job.attempts}x: ${msg}` });
        await notify(db, "Tarefa falhou definitivamente", `${job.type} falhou ${job.attempts} vezes.\nÚltimo erro: ${msg}`);
      }
    }
  }
  return out;
}

export async function runForever(db: DB, opts: { idleMs?: number } = {}) {
  let stop = false;
  const onSig = () => { stop = true; };
  process.on("SIGINT", onSig); process.on("SIGTERM", onSig);
  while (!stop) {
    try { await runOnce(db, { maxMs: 5 * 60_000 }); }
    catch (e) { console.error("[worker] erro no ciclo:", e); }
    await new Promise((r) => setTimeout(r, opts.idleMs ?? 30_000));
  }
}
