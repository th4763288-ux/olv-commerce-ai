import { and, eq, lt, sql } from "drizzle-orm";
import type { DB } from "./db/client.js";
import { jobs } from "./db/schema.js";

export type Job = typeof jobs.$inferSelect;

export interface EnqueueOptions {
  runAt?: Date;
  maxAttempts?: number;
  /** Evita duplicar a mesma tarefa (ex.: "agent:research:2026-12-17T10"). */
  dedupeKey?: string;
}

export async function enqueue(db: DB, type: string, payload: Record<string, unknown> = {}, opts: EnqueueOptions = {}) {
  const rows = await db.insert(jobs).values({
    type, payload, runAt: opts.runAt ?? new Date(), maxAttempts: opts.maxAttempts ?? 3, dedupeKey: opts.dedupeKey,
  }).onConflictDoNothing({ target: jobs.dedupeKey }).returning();
  return rows[0] ?? null; // null = já existia (dedupe)
}

/** Pega o próximo job pronto. SKIP LOCKED permite vários workers ao mesmo tempo sem conflito. */
export async function claimNext(db: DB): Promise<Job | null> {
  const rows = await db.execute(sql`
    UPDATE jobs SET status = 'running', locked_at = now(), attempts = attempts + 1
    WHERE id = (
      SELECT id FROM jobs WHERE status = 'queued' AND run_at <= now()
      ORDER BY run_at, id FOR UPDATE SKIP LOCKED LIMIT 1
    )
    RETURNING id`);
  const id = (rows as unknown as { id: number }[])[0]?.id;
  if (!id) return null;
  const [job] = await db.select().from(jobs).where(eq(jobs.id, Number(id)));
  return job ?? null;
}

export async function completeJob(db: DB, id: number, result: Record<string, unknown> = {}) {
  await db.update(jobs).set({ status: "done", result, finishedAt: new Date(), lockedAt: null }).where(eq(jobs.id, id));
}

/** Backoff exponencial: 1, 2, 4, 8... minutos. Esgotadas as tentativas, vai para "dead". */
export function backoffMs(attempts: number) {
  return Math.min(2 ** Math.max(0, attempts - 1), 60) * 60_000;
}

export async function failJob(db: DB, job: Job, error: string): Promise<"retry" | "dead"> {
  const dead = job.attempts >= job.maxAttempts;
  await db.update(jobs).set({
    status: dead ? "dead" : "queued",
    lastError: error.slice(0, 2000),
    lockedAt: null,
    runAt: dead ? job.runAt : new Date(Date.now() + backoffMs(job.attempts)),
    finishedAt: dead ? new Date() : null,
  }).where(eq(jobs.id, job.id));
  return dead ? "dead" : "retry";
}

/** Jobs "running" há muito tempo (worker caiu no meio) voltam para a fila. */
export async function recoverStale(db: DB, olderThanMinutes = 15) {
  const cutoff = new Date(Date.now() - olderThanMinutes * 60_000);
  const rows = await db.update(jobs).set({ status: "queued", lockedAt: null })
    .where(and(eq(jobs.status, "running"), lt(jobs.lockedAt, cutoff))).returning({ id: jobs.id });
  return rows.length;
}

export async function pruneJobs(db: DB, olderThanDays = 14) {
  const cutoff = new Date(Date.now() - olderThanDays * 86_400_000);
  const rows = await db.delete(jobs).where(and(eq(jobs.status, "done"), lt(jobs.createdAt, cutoff))).returning({ id: jobs.id });
  return rows.length;
}
