import { Router } from "express";
import { prisma } from "../../lib/prisma";
import { asyncHandler } from "../../lib/asyncHandler";
import { requireOwnedStaff } from "../../lib/ownership";
import { validate } from "../../middleware/validate";
import { authenticate, requireRole } from "../../middleware/auth";
import { hoursSchema } from "../shops/shop.schema";

const router = Router();

// PUT /staff/:id/hours  (replaces the whole weekly schedule)
router.put(
  "/:id/hours",
  authenticate,
  requireRole("OWNER"),
  validate(hoursSchema),
  asyncHandler(async (req, res) => {
    const staff = await requireOwnedStaff(String(req.params.id), req.user!.id);
    const { hours } = req.body as {
      hours: { weekday: number; startTime: string; endTime: string }[];
    };

    await prisma.$transaction([
      prisma.workingHours.deleteMany({ where: { staffId: staff.id } }),
      prisma.workingHours.createMany({ data: hours.map((h) => ({ ...h, staffId: staff.id })) }),
    ]);

    const workingHours = await prisma.workingHours.findMany({
      where: { staffId: staff.id },
      orderBy: { weekday: "asc" },
    });
    res.json({ workingHours });
  })
);

export default router;
