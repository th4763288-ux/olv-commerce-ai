import { gte, sql } from "drizzle-orm";
import type { DB } from "./db/client.js";
import { apiCosts } from "./db/schema.js";
import { getSettings, setSettings } from "./lib/settings.js";
import { logActivity } from "./lib/log.js";
import { notify } from "./lib/notify.js";

export class BudgetExceededError extends Error {
  constructor(message: string, readonly service: string) { super(message); this.name = "BudgetExceededError"; }
}
export class KillSwitchError extends Error {
  constructor() { super("Kill switch ativado: todas as tarefas estão pausadas."); this.name = "KillSwitchError"; }
}

function startOfDay(d = new Date()) { const x = new Date(d); x.setUTCHours(0, 0, 0, 0); return x; }
function startOfMonth(d = new Date()) { return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)); }

export async function spentSince(db: DB, since: Date): Promise<number> {
  const [row] = await db.select({ total: sql<string>`coalesce(sum(${apiCosts.costUsd}), 0)` })
    .from(apiCosts).where(gte(apiCosts.at, since));
  return Number(row?.total ?? 0);
}

export async function budgetStatus(db: DB) {
  const s = await getSettings(db);
  const [today, month] = await Promise.all([spentSince(db, startOfDay()), spentSince(db, startOfMonth())]);
  return {
    today, month,
    dailyLimit: s.budget_daily_usd, monthlyLimit: s.budget_monthly_usd,
    pausedServices: s.paused_services, killSwitch: s.kill_switch,
  };
}

/**
 * Guardião de Orçamento: TODA chamada a serviço pago deve passar por aqui.
 * Antes de chamar, confere kill switch, serviço pausado e se (gasto + estimativa) cabe nos limites.
 * Limite 0 significa "nenhum gasto permitido" (modo custo zero).
 */
export async function guardedCall<T>(
  db: DB,
  opts: { service: string; operation: string; estimatedUsd: number; agentId?: string },
  fn: () => Promise<{ result: T; actualUsd?: number; units?: number }>,
): Promise<T> {
  const st = await budgetStatus(db);
  if (st.killSwitch) throw new KillSwitchError();
  if (st.pausedServices.includes(opts.service)) {
    throw new BudgetExceededError(`Serviço ${opts.service} está pausado por limite de gasto.`, opts.service);
  }
  const over =
    st.today + opts.estimatedUsd > st.dailyLimit ? `diário (US$ ${st.dailyLimit.toFixed(2)})` :
    st.month + opts.estimatedUsd > st.monthlyLimit ? `mensal (US$ ${st.monthlyLimit.toFixed(2)})` : null;
  if (over && opts.estimatedUsd > 0) {
    await setSettings(db, { paused_services: [...new Set([...st.pausedServices, opts.service])] });
    const msg = `Chamada a ${opts.service}/${opts.operation} (≈ US$ ${opts.estimatedUsd.toFixed(4)}) bloqueada: limite ${over} atingido. Serviço pausado.`;
    await logActivity(db, { actor: "guardiao", action: "budget.blocked", level: "warn", message: msg, data: { ...opts } });
    await notify(db, "Limite de gasto atingido", msg);
    throw new BudgetExceededError(msg, opts.service);
  }
  const { result, actualUsd, units } = await fn();
  await db.insert(apiCosts).values({
    service: opts.service, operation: opts.operation, costUsd: actualUsd ?? opts.estimatedUsd, units, agentId: opts.agentId,
  });
  return result;
}
