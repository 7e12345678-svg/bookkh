import { z } from "zod";

const slugRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const nonEmpty = (o: object) => Object.keys(o).length > 0;
const validTimezone = (tz: string) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

export const createShopSchema = z.object({
  name: z.string().trim().min(2).max(80),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(3)
    .max(40)
    .regex(slugRegex, "Use lowercase letters, numbers and dashes only")
    .optional(),
  address: z.string().trim().max(200).optional(),
  phone: z.string().trim().max(20).optional(),
});

export const updateShopSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    address: z.string().trim().max(200),
    phone: z.string().trim().max(20),
    timezone: z.string().trim().refine(validTimezone, "Invalid timezone"),
  })
  .partial()
  .refine(nonEmpty, "Provide at least one field");

const serviceBase = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(500).optional(),
  durationMin: z.number().int().min(5).max(480),
  priceCents: z.number().int().min(0).max(10_000_000),
  depositCents: z.number().int().min(0).optional(),
  active: z.boolean().optional(),
});

export const createServiceSchema = serviceBase.refine(
  (s) => (s.depositCents ?? 0) <= s.priceCents,
  { message: "depositCents cannot exceed priceCents", path: ["depositCents"] }
);

export const updateServiceSchema = serviceBase.partial().refine(nonEmpty, "Provide at least one field");

export const createStaffSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(8).max(72),
  phone: z.string().trim().max(20).optional(),
  title: z.string().trim().max(60).optional(),
});

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM (24h)");

export const hoursSchema = z
  .object({
    hours: z
      .array(
        z
          .object({
            weekday: z.number().int().min(0).max(6),
            startTime: time,
            endTime: time,
          })
          .refine((h) => h.startTime < h.endTime, { message: "startTime must be before endTime" })
      )
      .max(7),
  })
  .refine((b) => new Set(b.hours.map((h) => h.weekday)).size === b.hours.length, {
    message: "Duplicate weekday",
  });
