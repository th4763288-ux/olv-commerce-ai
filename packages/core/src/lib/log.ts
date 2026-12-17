import type { DB } from "../db/client.js";
import { activityLog } from "../db/schema.js";

export interface LogEntry {
  actor: string;
  action: string;
  message: string;
  level?: "info" | "warn" | "error";
  entity?: string;
  entityId?: string | number;
  data?: Record<string, unknown>;
}

export async function logActivity(db: DB, e: LogEntry) {
  const line = `[${e.level ?? "info"}] ${e.actor} ${e.action}: ${e.message}`;
  if (process.env.NODE_ENV !== "test") (e.level === "error" ? console.error : console.log)(line);
  await db.insert(activityLog).values({
    actor: e.actor, action: e.action, message: e.message, level: e.level ?? "info",
    entity: e.entity, entityId: e.entityId === undefined ? undefined : String(e.entityId), data: e.data,
  });
}
