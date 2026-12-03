import { z } from "zod";
import { isRealDate } from "../../lib/time";

export const dateSchema = z
  .string()
  .refine(isRealDate, "Use a real date in YYYY-MM-DD format");

export const availabilityQuery = z.object({
  serviceId: z.string().min(1),
  staffId: z.string().min(1).optional(),
  date: dateSchema,
});

export const createBookingSchema = z.object({
  serviceId: z.string().min(1),
  staffId: z.string().min(1),
  // ISO 8601 with offset, e.g. 2026-12-07T09:00:00+07:00
  startsAt: z.string().datetime({ offset: true }),
  note: z.string().trim().max(300).optional(),
});

export const statusSchema = z.object({
  status: z.enum(["CONFIRMED", "COMPLETED", "CANCELLED", "NO_SHOW"]),
});
