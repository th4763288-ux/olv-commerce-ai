// Função serverless da Vercel: serve a API, o redirecionamento /go e o sitemap.
import type { IncomingMessage, ServerResponse } from "node:http";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../apps/server/src/app.js";

let ready: Promise<FastifyInstance> | undefined;

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  ready ??= buildApp().then(async (app) => { await app.ready(); return app; });
  const app = await ready;
  app.server.emit("request", req, res);
}
