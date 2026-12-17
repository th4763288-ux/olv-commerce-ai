import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import cookie from "@fastify/cookie";
import jwt from "@fastify/jwt";
import rateLimit from "@fastify/rate-limit";
import { timingSafeEqual, createHash } from "node:crypto";
import { ZodError } from "zod";
import { sql } from "drizzle-orm";
import { getDb, logActivity, type DB } from "@olv/core";
import { storeRoutes } from "./routes/store.js";
import { adminRoutes } from "./routes/admin.js";

declare module "fastify" {
  interface FastifyInstance { db: DB; requireAdmin: (req: FastifyRequest, reply: FastifyReply) => Promise<void> }
}

export interface AppOptions { db?: DB; logger?: boolean }

function safeEqual(a: string, b: string) {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

export async function buildApp(opts: AppOptions = {}): Promise<FastifyInstance> {
  const secret = process.env.SESSION_SECRET;
  const password = process.env.ADMIN_PASSWORD;
  if (!secret || secret.length < 16) throw new Error("SESSION_SECRET ausente ou curto (mínimo 16 caracteres).");
  if (!password || password.length < 8) throw new Error("ADMIN_PASSWORD ausente ou curto (mínimo 8 caracteres).");

  const app = Fastify({ logger: opts.logger ?? false, trustProxy: true, bodyLimit: 5 * 1024 * 1024 });
  app.decorate("db", opts.db ?? getDb());
  await app.register(cookie);
  await app.register(jwt, { secret, cookie: { cookieName: "olv_session", signed: false } });
  await app.register(rateLimit, { global: false });

  app.decorate("requireAdmin", async (req: FastifyRequest, reply: FastifyReply) => {
    try { await req.jwtVerify(); } catch { return reply.code(401).send({ error: "Faça login no painel." }); }
  });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof ZodError) return reply.code(400).send({ error: "Dados inválidos", issues: err.issues });
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    if (status >= 500) app.log.error(err);
    return reply.code(status).send({ error: status >= 500 ? "Erro interno" : (err as Error).message });
  });

  app.get("/api/health", async () => {
    await app.db.execute(sql`select 1`);
    return { ok: true, at: new Date().toISOString() };
  });

  app.post("/api/admin/login", { config: { rateLimit: { max: 10, timeWindow: "15 minutes" } } }, async (req, reply) => {
    const body = (req.body ?? {}) as { password?: string };
    if (!body.password || !safeEqual(body.password, password)) {
      await logActivity(app.db, { actor: "admin", action: "auth.failed", level: "warn", message: "Tentativa de login com senha incorreta" });
      return reply.code(401).send({ error: "Senha incorreta." });
    }
    const token = app.jwt.sign({ role: "admin" }, { expiresIn: "7d" });
    reply.setCookie("olv_session", token, {
      path: "/", httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", maxAge: 7 * 86_400,
    });
    await logActivity(app.db, { actor: "admin", action: "auth.login", message: "Login no painel" });
    return { ok: true };
  });
  app.post("/api/admin/logout", async (_req, reply) => { reply.clearCookie("olv_session", { path: "/" }); return { ok: true }; });

  await app.register(storeRoutes);
  await app.register(adminRoutes, { prefix: "/api/admin" });
  return app;
}
