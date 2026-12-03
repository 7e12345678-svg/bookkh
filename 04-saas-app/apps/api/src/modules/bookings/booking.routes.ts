import { notifyBooking } from "../../lib/notify";
import { Router } from "express";
import { BookingStatus, Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../lib/errors";
import { asyncHandler } from "../../lib/asyncHandler";
import { baseSlots } from "../../lib/slots";
import {
  MAX_DAYS_AHEAD,
  holdCutoff,
  weekdayOf,
  ymdInZone,
  zonedToUtc,
} from "../../lib/time";
import { validate } from "../../middleware/validate";
import { AuthUser, authenticate, requireRole } from "../../middleware/auth";
import { createBookingSchema, dateSchema, statusSchema } from "./booking.schema";

const router = Router();
export const shopBookings = Router();

const CUSTOMER_CANCEL_WINDOW_MS = 2 * 60 * 60 * 1000;

const TRANSITIONS: Record<BookingStatus, BookingStatus[]> = {
  PENDING: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["COMPLETED", "NO_SHOW", "CANCELLED"],
  COMPLETED: [],
  CANCELLED: [],
  NO_SHOW: [],
};

const bookingInclude = {
  service: { select: { name: true, durationMin: true, priceCents: true, depositCents: true } },
  staff: { select: { id: true, user: { select: { name: true } } } },
  shop: { select: { id: true, name: true, slug: true } },
} satisfies Prisma.BookingInclude;

// Owner of the shop, or a staff member who works in that shop
async function canManageShop(user: AuthUser, shop: { id: string; ownerId: string }) {
  if (user.role === "OWNER") return shop.ownerId === user.id;
  if (user.role === "STAFF") {
    const staff = await prisma.staff.findUnique({ where: { userId: user.id } });
    return staff?.shopId === shop.id;
  }
  return false;
}

const isSerializationFailure = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2034";

// Raised by the optional PostgreSQL exclusion constraint (step 3)
const isOverlapViolation = (e: unknown) =>
  /booking_no_overlap|23P01|exclusion/i.test(String((e as Error)?.message ?? ""));

async function createBookingSafely(input: {
  shopId: string;
  serviceId: string;
  staffId: string;
  customerId: string;
  startsAt: Date;
  endsAt: Date;
  status: BookingStatus;
  note?: string;
}) {
  const MAX_ATTEMPTS = 3;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      return await prisma.$transaction(
        async (tx) => {
          // Release expired payment holds for this staff member
          await tx.booking.updateMany({
            where: { staffId: input.staffId, status: "PENDING", createdAt: { lt: holdCutoff() } },
            data: { status: "CANCELLED" },
          });

          const clash = await tx.booking.findFirst({
            where: {
              staffId: input.staffId,
              status: { in: ["PENDING", "CONFIRMED"] },
              startsAt: { lt: input.endsAt },
              endsAt: { gt: input.startsAt },
            },
            select: { id: true },
          });
          if (clash) throw new AppError(409, "SLOT_TAKEN", "This time slot was just taken");

          return tx.booking.create({ data: input, include: bookingInclude });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
      );
    } catch (e) {
      if (e instanceof AppError) throw e;
      if (isSerializationFailure(e) && attempt < MAX_ATTEMPTS) continue; // retry
      if (isSerializationFailure(e) || isOverlapViolation(e)) {
        throw new AppError(409, "SLOT_TAKEN", "This time slot was just taken");
      }
      throw e;
    }
  }
  throw new AppError(409, "SLOT_TAKEN", "Please try again");
}

// POST /bookings (customer)
router.post(
  "/",
  authenticate,
  requireRole("CUSTOMER"),
  validate(createBookingSchema),
  asyncHandler(async (req, res) => {
    const { serviceId, staffId, startsAt: startsAtRaw, note } = req.body;
    const startsAt = new Date(startsAtRaw);

    const service = await prisma.service.findFirst({
      where: { id: serviceId, active: true },
      include: { shop: true },
    });
    if (!service) throw new AppError(404, "SERVICE_NOT_FOUND", "Service not found");

    const staff = await prisma.staff.findFirst({
      where: { id: staffId, shopId: service.shopId },
      include: { workingHours: true },
    });
    if (!staff) throw new AppError(404, "STAFF_NOT_FOUND", "Staff not found");

    const tz = service.shop.timezone;
    const now = new Date();
    if (startsAt.getTime() <= now.getTime()) {
      throw new AppError(400, "PAST_TIME", "Start time must be in the future");
    }

    const date = ymdInZone(startsAt, tz);
    const maxDate = ymdInZone(new Date(now.getTime() + MAX_DAYS_AHEAD * 86_400_000), tz);
    if (date > maxDate) throw new AppError(400, "DATE_OUT_OF_RANGE", "Too far in advance");

    // Must be exactly one of the staff member's valid slots
    const hours = staff.workingHours.find((h) => h.weekday === weekdayOf(date));
    const valid = hours
      ? baseSlots(hours, date, tz, service.durationMin).some((s) => s.getTime() === startsAt.getTime())
      : false;
    if (!valid) {
      throw new AppError(400, "OUTSIDE_WORKING_HOURS", "Staff is not available at this time");
    }

    const endsAt = new Date(startsAt.getTime() + service.durationMin * 60_000);
    const booking = await createBookingSafely({
      shopId: service.shopId,
      serviceId: service.id,
      staffId: staff.id,
      customerId: req.user!.id,
      startsAt,
      endsAt,
      // A deposit must be paid first (Phase 5); no deposit means confirmed immediately
      status: service.depositCents > 0 ? "PENDING" : "CONFIRMED",
      note,
    });

    void notifyBooking(booking.id, "created");
    res.status(201).json({ booking });
  })
);

// GET /bookings/me (customer)
router.get(
  "/me",
  authenticate,
  requireRole("CUSTOMER"),
  asyncHandler(async (req, res) => {
    const bookings = await prisma.booking.findMany({
      where: { customerId: req.user!.id },
      include: bookingInclude,
      orderBy: { startsAt: "desc" },
      take: 100,
    });
    res.json({ bookings });
  })
);

// PATCH /bookings/:id/status (owner or staff of that shop)
router.patch(
  "/:id/status",
  authenticate,
  requireRole("OWNER", "STAFF"),
  validate(statusSchema),
  asyncHandler(async (req, res) => {
    const booking = await prisma.booking.findUnique({
      where: { id: String(req.params.id) },
      include: { shop: { select: { id: true, ownerId: true } } },
    });
    if (!booking || !(await canManageShop(req.user!, booking.shop))) {
      throw new AppError(404, "BOOKING_NOT_FOUND", "Booking not found");
    }

    const next = req.body.status as BookingStatus;
    if (!TRANSITIONS[booking.status].includes(next)) {
      throw new AppError(409, "INVALID_TRANSITION", `Cannot change ${booking.status} to ${next}`);
    }

    const updated = await prisma.booking.update({
      where: { id: booking.id },
      data: { status: next },
      include: bookingInclude,
    });
    void notifyBooking(updated.id, "updated");
    res.json({ booking: updated });
  })
);

// POST /bookings/:id/cancel (the customer, or the shop owner/staff)
router.post(
  "/:id/cancel",
  authenticate,
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const booking = await prisma.booking.findUnique({
      where: { id: String(req.params.id) },
      include: { shop: { select: { id: true, ownerId: true } } },
    });

    let allowed = false;
    if (booking) {
      allowed =
        user.role === "CUSTOMER"
          ? booking.customerId === user.id
          : await canManageShop(user, booking.shop);
    }
    if (!booking || !allowed) throw new AppError(404, "BOOKING_NOT_FOUND", "Booking not found");

    if (!["PENDING", "CONFIRMED"].includes(booking.status)) {
      throw new AppError(409, "INVALID_TRANSITION", `Booking is already ${booking.status}`);
    }
    if (user.role === "CUSTOMER" && booking.startsAt.getTime() - Date.now() < CUSTOMER_CANCEL_WINDOW_MS) {
      throw new AppError(400, "CANCEL_TOO_LATE", "Customers can cancel up to 2 hours before the start");
    }

    const updated = await prisma.booking.update({
      where: { id: booking.id },
      data: { status: "CANCELLED" },
      include: bookingInclude,
    });
    void notifyBooking(updated.id, "updated");
    res.json({ booking: updated });
  })
);

// GET /shops/:shopId/bookings?date=YYYY-MM-DD (owner or staff of that shop)
shopBookings.get(
  "/:shopId/bookings",
  authenticate,
  requireRole("OWNER", "STAFF"),
  asyncHandler(async (req, res) => {
    const shop = await prisma.shop.findUnique({ where: { id: String(req.params.shopId) } });
    if (!shop || !(await canManageShop(req.user!, shop))) {
      throw new AppError(404, "SHOP_NOT_FOUND", "Shop not found");
    }

    let range: { gte: Date; lt: Date } | undefined;
    if (req.query.date) {
      const date = dateSchema.parse(req.query.date);
      const start = zonedToUtc(date, "00:00", shop.timezone);
      range = { gte: start, lt: new Date(start.getTime() + 25 * 3_600_000) };
    }

    const bookings = await prisma.booking.findMany({
      where: { shopId: shop.id, ...(range ? { startsAt: range } : {}) },
      include: {
        ...bookingInclude,
        customer: { select: { id: true, name: true, phone: true } },
      },
      orderBy: { startsAt: "asc" },
    });
    res.json({ bookings });
  })
);

export default router;
