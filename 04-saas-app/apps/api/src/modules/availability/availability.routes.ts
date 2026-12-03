import { Router } from "express";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../lib/errors";
import { asyncHandler } from "../../lib/asyncHandler";
import { activeBookingWhere, baseSlots, freeSlots } from "../../lib/slots";
import { MAX_DAYS_AHEAD, hhmmInZone, weekdayOf, ymdInZone, zonedToUtc } from "../../lib/time";
import { availabilityQuery } from "../bookings/booking.schema";

const router = Router();

// GET /availability?serviceId=...&date=YYYY-MM-DD&staffId=... (public)
router.get(
  "/",
  asyncHandler(async (req, res) => {
    const q = availabilityQuery.parse(req.query);

    const service = await prisma.service.findFirst({
      where: { id: q.serviceId, active: true },
      include: { shop: true },
    });
    if (!service) throw new AppError(404, "SERVICE_NOT_FOUND", "Service not found");

    const tz = service.shop.timezone;
    const now = new Date();
    const today = ymdInZone(now, tz);
    const maxDate = ymdInZone(new Date(now.getTime() + MAX_DAYS_AHEAD * 86_400_000), tz);
    if (q.date < today || q.date > maxDate) {
      throw new AppError(400, "DATE_OUT_OF_RANGE", `Date must be between ${today} and ${maxDate}`);
    }

    const weekday = weekdayOf(q.date);
    const staffList = await prisma.staff.findMany({
      where: { shopId: service.shopId, ...(q.staffId ? { id: q.staffId } : {}) },
      include: {
        user: { select: { name: true } },
        workingHours: { where: { weekday } },
      },
    });

    const dayStart = zonedToUtc(q.date, "00:00", tz);
    const dayEnd = new Date(dayStart.getTime() + 25 * 3_600_000);
    const busy = await prisma.booking.findMany({
      where: {
        staffId: { in: staffList.map((s) => s.id) },
        startsAt: { lt: dayEnd },
        endsAt: { gt: dayStart },
        ...activeBookingWhere(now),
      },
      select: { staffId: true, startsAt: true, endsAt: true },
    });

    const staff = staffList.map((s) => {
      const hours = s.workingHours[0];
      const mine = busy.filter((b) => b.staffId === s.id);
      const slots = hours
        ? freeSlots(baseSlots(hours, q.date, tz, service.durationMin), service.durationMin, mine, now)
        : [];
      return {
        staffId: s.id,
        name: s.user.name,
        slots: slots.map((d) => ({ startsAt: d.toISOString(), label: hhmmInZone(d, tz) })),
      };
    });

    res.json({
      date: q.date,
      timezone: tz,
      service: {
        id: service.id,
        name: service.name,
        durationMin: service.durationMin,
        priceCents: service.priceCents,
        depositCents: service.depositCents,
      },
      staff,
    });
  })
);

export default router;
