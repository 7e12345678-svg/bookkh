import { prisma } from "./prisma";
import { sendTelegram } from "./telegram";
import { BookingEvent, customerBookingText, shopBookingText } from "./messages";

// Fire-and-forget: call it with `void notifyBooking(...)`. It never throws.
export async function notifyBooking(bookingId: string, event: BookingEvent) {
  try {
    const b = await prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        service: true,
        customer: true,
        shop: { include: { owner: true } },
        staff: { include: { user: true } },
      },
    });
    if (!b) return;

    const jobs: Promise<unknown>[] = [];
    if (b.customer.telegramId) {
      jobs.push(sendTelegram(b.customer.telegramId, customerBookingText(event, b)));
    }

    const shopText = shopBookingText(event, b);
    const seen = new Set<string>();
    for (const u of [b.shop.owner, b.staff.user]) {
      if (u.telegramId && !seen.has(u.telegramId)) {
        seen.add(u.telegramId);
        jobs.push(sendTelegram(u.telegramId, shopText));
      }
    }
    await Promise.all(jobs);
  } catch (e) {
    console.error("notifyBooking failed:", (e as Error).message);
  }
}
