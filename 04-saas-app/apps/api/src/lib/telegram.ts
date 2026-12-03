import { env } from "../env";
import { prisma } from "./prisma";
import { t } from "./messages";

async function tg<T>(method: string, body: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await res.json()) as { ok: boolean; result?: T; description?: string };
  if (!data.ok) throw new Error(`Telegram ${method}: ${data.description ?? res.status}`);
  return data.result as T;
}

let cachedUsername: string | undefined;
export async function getBotUsername() {
  if (!cachedUsername) {
    const me = await tg<{ username: string }>("getMe");
    cachedUsername = me.username;
  }
  return cachedUsername;
}

// Never throws: a failed notification must not break a booking
export async function sendTelegram(chatId: string, text: string) {
  if (!env.TELEGRAM_BOT_TOKEN || !chatId) return false;
  try {
    await tg("sendMessage", {
      chat_id: chatId,
      text,
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
    });
    return true;
  } catch (e) {
    console.error("Telegram send failed:", (e as Error).message);
    return false;
  }
}

interface Update {
  update_id: number;
  message?: { text?: string; chat: { id: number; type: string } };
}

async function handleUpdate(u: Update) {
  const msg = u.message;
  if (!msg?.text || msg.chat.type !== "private") return;
  const chatId = String(msg.chat.id);

  const m = msg.text.trim().match(/^\/start(?:@\w+)?(?:\s+(\S+))?$/);
  if (!m || !m[1]) {
    await sendTelegram(chatId, t.startHelp);
    return;
  }

  const link = await prisma.telegramLink.findUnique({ where: { code: m[1] } });
  if (!link || link.expiresAt.getTime() < Date.now()) {
    if (link) await prisma.telegramLink.delete({ where: { code: link.code } });
    await sendTelegram(chatId, t.linkExpired);
    return;
  }

  // One Telegram chat belongs to one BookKH user at a time
  await prisma.$transaction([
    prisma.user.updateMany({
      where: { telegramId: chatId, id: { not: link.userId } },
      data: { telegramId: null },
    }),
    prisma.user.update({ where: { id: link.userId }, data: { telegramId: chatId } }),
    prisma.telegramLink.delete({ where: { code: link.code } }),
  ]);
  await sendTelegram(chatId, t.linked);
}

export async function startTelegramBot() {
  if (!env.TELEGRAM_BOT_TOKEN) {
    console.log("Telegram disabled (no TELEGRAM_BOT_TOKEN in .env)");
    return;
  }
  const username = await getBotUsername();
  await tg("deleteWebhook"); // polling and webhook cannot be used together
  console.log(`Telegram bot connected as @${username}`);

  let offset = 0;
  for (;;) {
    try {
      const updates = await tg<Update[]>("getUpdates", {
        offset,
        timeout: 25,
        allowed_updates: ["message"],
      });
      for (const u of updates) {
        offset = u.update_id + 1;
        try {
          await handleUpdate(u);
        } catch (e) {
          console.error("Telegram update failed:", (e as Error).message);
        }
      }
    } catch (e) {
      console.error("Telegram polling error:", (e as Error).message);
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}
