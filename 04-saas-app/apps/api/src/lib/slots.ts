import { Prisma } from "@prisma/client";
import { HOLD_MINUTES, SLOT_STEP_MIN, holdCutoff, zonedToUtc } from "./time";

export { HOLD_MINUTES };

// Bookings that currently block a time slot:
// CONFIRMED, or PENDING that is still inside its payment hold window
export function activeBookingWhere(now = new Date()): Prisma.BookingWhereInput {
  return {
    OR: [{ status: "CONFIRMED" }, { status: "PENDING", createdAt: { gt: holdCutoff(now) } }],
  };
}

// All possible start times inside the staff's working hours for one date
export function baseSlots(
  hours: { startTime: string; endTime: string },
  date: string,
  tz: string,
  durationMin: number
): Date[] {
  const start = zonedToUtc(date, hours.startTime, tz).getTime();
  const end = zonedToUtc(date, hours.endTime, tz).getTime();
  const slots: Date[] = [];
  for (let t = start; t + durationMin * 60_000 <= end; t += SLOT_STEP_MIN * 60_000) {
    slots.push(new Date(t));
  }
  return slots;
}

// Remove past slots and slots that overlap an existing booking
export function freeSlots(
  slots: Date[],
  durationMin: number,
  busy: { startsAt: Date; endsAt: Date }[],
  now = new Date()
): Date[] {
  const durMs = durationMin * 60_000;
  return slots.filter((s) => {
    const start = s.getTime();
    const end = start + durMs;
    if (start <= now.getTime()) return false;
    return !busy.some((b) => b.startsAt.getTime() < end && b.endsAt.getTime() > start);
  });
}
