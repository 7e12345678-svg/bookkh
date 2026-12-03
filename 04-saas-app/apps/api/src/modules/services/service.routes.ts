import { Router } from "express";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../lib/errors";
import { asyncHandler } from "../../lib/asyncHandler";
import { requireOwnedService } from "../../lib/ownership";
import { validate } from "../../middleware/validate";
import { authenticate, requireRole } from "../../middleware/auth";
import { updateServiceSchema } from "../shops/shop.schema";

const router = Router();
const ownerOnly = [authenticate, requireRole("OWNER")];

// PATCH /services/:id
router.patch(
  "/:id",
  ...ownerOnly,
  validate(updateServiceSchema),
  asyncHandler(async (req, res) => {
    const existing = await requireOwnedService(String(req.params.id), req.user!.id);

    const price = req.body.priceCents ?? existing.priceCents;
    const deposit = req.body.depositCents ?? existing.depositCents;
    if (deposit > price) {
      throw new AppError(400, "VALIDATION_ERROR", "depositCents cannot exceed priceCents");
    }

    const service = await prisma.service.update({ where: { id: existing.id }, data: req.body });
    res.json({ service });
  })
);

// DELETE /services/:id
// If bookings already use this service we only deactivate it, to keep booking history intact
router.delete(
  "/:id",
  ...ownerOnly,
  asyncHandler(async (req, res) => {
    const existing = await requireOwnedService(String(req.params.id), req.user!.id);

    const used = await prisma.booking.count({ where: { serviceId: existing.id } });
    if (used > 0) {
      await prisma.service.update({ where: { id: existing.id }, data: { active: false } });
      return res.json({ ok: true, deactivated: true });
    }

    await prisma.service.delete({ where: { id: existing.id } });
    res.json({ ok: true, deleted: true });
  })
);

export default router;
