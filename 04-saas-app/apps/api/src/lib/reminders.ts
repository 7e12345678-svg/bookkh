import { env } from "../env";
import { prisma } from "./prisma";
import { isUniqueError } from "./ownership";
import { sendTelegram } from "./telegram";
import { reminderText } from "./messages";

const REMINDER_BEFORE_MIN = 60;

async function sendDueReminders() {
  const now = new Date();
  const soon = new Date(now.getTime() + REMINDER_BEFORE_MIN * 60_000);

  const bookings = await prisma.booking.findMany({
    where: { status: "CONFIRMED", startsAt: { gt: now, lte: soon } },
    include: { service: true, customer: true, shop: true, staff: { include: { user: true } } },
  });
  if (bookings.length === 0) return;

  const done = await prisma.bookingReminder.findMany({
    where: { bookingId: { in: bookings.map((b) => b.id) } },
    select: { bookingId: true },
  });
  const doneIds = new Set(done.map((d) => d.bookingId));

  for (const b of bookings) {
    if (doneIds.has(b.id)) continue;
    // Claim first: the unique key guarantees only one reminder per booking
    try {
      await prisma.bookingReminder.create({ data: { bookingId: b.id } });
    } catch (e) {
      if (isUniqueError(e)) continue;
      throw e;
    }
    if (b.customer.telegramId) await sendTelegram(b.customer.telegramId, reminderText(b));
  }
}

export function startReminderJob() {
  if (!env.TELEGRAM_BOT_TOKEN) return;
  const run = async () => {
    try {
      await sendDueReminders();
    } catch (e) {
      console.error("Reminder job failed:", (e as Error).message);
    }
  };
  setInterval(run, 60_000);
  void run();
}
