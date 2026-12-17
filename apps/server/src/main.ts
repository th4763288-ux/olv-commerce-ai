import "dotenv/config";
import path from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildApp } from "./app.js";

const app = await buildApp({ logger: true });

// Em produção num servidor próprio, serve também o site já compilado (apps/web/dist).
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../web/dist");
if (process.env.SERVE_WEB === "1" && existsSync(dist)) {
  const indexHtml = readFileSync(path.join(dist, "index.html"), "utf8");
  app.setNotFoundHandler((req, reply) => {
    const file = path.join(dist, decodeURIComponent(req.url.split("?")[0]!));
    if (file.startsWith(dist) && existsSync(file) && !file.endsWith("/")) return reply.send(readFileSync(file));
    return reply.type("text/html").send(indexHtml);
  });
}

const port = Number(process.env.PORT ?? 3001);
await app.listen({ port, host: "0.0.0.0" });
