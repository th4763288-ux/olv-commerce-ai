import type { DB } from "../db/client.js";
import { notifications } from "../db/schema.js";

/**
 * Notificações. Telegram é gratuito: crie um bot com o @BotFather e defina
 * TELEGRAM_BOT_TOKEN e TELEGRAM_CHAT_ID. Sem essas variáveis, a notificação fica só no painel.
 */
export async function notify(db: DB, title: string, body: string, fetchImpl: typeof fetch = fetch) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  let sent = false;
  let error: string | undefined;
  if (token && chatId) {
    try {
      const res = await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chat_id: chatId, text: `🟡 ${title}\n\n${body}` }),
        signal: AbortSignal.timeout(10_000),
      });
      sent = res.ok;
      if (!res.ok) error = `Telegram HTTP ${res.status}`;
    } catch (e) {
      error = (e as Error).message;
    }
  }
  await db.insert(notifications).values({ channel: token ? "telegram" : "painel", title, body, sent, error });
  return { sent, error };
}
