import { Router } from "express";
import bcrypt from "bcryptjs";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../lib/errors";
import { asyncHandler } from "../../lib/asyncHandler";
import { uniqueSlug } from "../../lib/slug";
import { isUniqueError, requireOwnedShop } from "../../lib/ownership";
import { validate } from "../../middleware/validate";
import { authenticate, requireRole } from "../../middleware/auth";
import {
  createServiceSchema,
  createShopSchema,
  createStaffSchema,
  updateShopSchema,
} from "./shop.schema";

const router = Router();
const ownerOnly = [authenticate, requireRole("OWNER")];

// POST /shops
router.post(
  "/",
  ...ownerOnly,
  validate(createShopSchema),
  asyncHandler(async (req, res) => {
    const { name, slug, address, phone } = req.body;

    let finalSlug: string = slug;
    if (finalSlug) {
      const taken = await prisma.shop.findUnique({ where: { slug: finalSlug } });
      if (taken) throw new AppError(409, "SLUG_TAKEN", "This slug is already used");
    } else {
      finalSlug = await uniqueSlug(name);
    }

    try {
      const shop = await prisma.shop.create({
        data: { name, slug: finalSlug, address, phone, ownerId: req.user!.id },
      });
      res.status(201).json({ shop });
    } catch (e) {
      if (isUniqueError(e)) throw new AppError(409, "SLUG_TAKEN", "This slug is already used");
      throw e;
    }
  })
);

// GET /shops/mine  (must be declared before /:slug)
router.get(
  "/mine",
  ...ownerOnly,
  asyncHandler(async (req, res) => {
    const shops = await prisma.shop.findMany({
      where: { ownerId: req.user!.id },
      orderBy: { createdAt: "desc" },
    });
    res.json({ shops });
  })
);

// GET /shops/:slug  (public shop page)
router.get(
  "/:slug",
  asyncHandler(async (req, res) => {
    const shop = await prisma.shop.findUnique({
      where: { slug: String(req.params.slug) },
      select: {
        id: true,
        slug: true,
        name: true,
        address: true,
        phone: true,
        timezone: true,
        services: {
          where: { active: true },
          select: { id: true, name: true, description: true, durationMin: true, priceCents: true, depositCents: true },
        },
        staff: { select: { id: true, title: true, user: { select: { name: true } } } },
      },
    });
    if (!shop) throw new AppError(404, "SHOP_NOT_FOUND", "Shop not found");
    res.json({ shop });
  })
);

// PATCH /shops/:id
router.patch(
  "/:id",
  ...ownerOnly,
  validate(updateShopSchema),
  asyncHandler(async (req, res) => {
    const shop = await requireOwnedShop(String(req.params.id), req.user!.id);
    const updated = await prisma.shop.update({ where: { id: shop.id }, data: req.body });
    res.json({ shop: updated });
  })
);

// GET /shops/:shopId/services  (public: active services only)
router.get(
  "/:shopId/services",
  asyncHandler(async (req, res) => {
    const services = await prisma.service.findMany({
      where: { shopId: String(req.params.shopId), active: true },
      orderBy: { name: "asc" },
    });
    res.json({ services });
  })
);

// POST /shops/:shopId/services
router.post(
  "/:shopId/services",
  ...ownerOnly,
  validate(createServiceSchema),
  asyncHandler(async (req, res) => {
    const shop = await requireOwnedShop(String(req.params.shopId), req.user!.id);
    const service = await prisma.service.create({
      data: { ...req.body, depositCents: req.body.depositCents ?? 0, shopId: shop.id },
    });
    res.status(201).json({ service });
  })
);

// GET /shops/:shopId/staff
router.get(
  "/:shopId/staff",
  ...ownerOnly,
  asyncHandler(async (req, res) => {
    const shop = await requireOwnedShop(String(req.params.shopId), req.user!.id);
    const staff = await prisma.staff.findMany({
      where: { shopId: shop.id },
      include: {
        user: { select: { id: true, name: true, email: true, phone: true } },
        workingHours: { orderBy: { weekday: "asc" } },
      },
    });
    res.json({ staff });
  })
);

// POST /shops/:shopId/staff  (owner creates a STAFF account + staff profile)
router.post(
  "/:shopId/staff",
  ...ownerOnly,
  validate(createStaffSchema),
  asyncHandler(async (req, res) => {
    const shop = await requireOwnedShop(String(req.params.shopId), req.user!.id);
    const { name, email, password, phone, title } = req.body;

    const passwordHash = await bcrypt.hash(password, 12);
    try {
      const staff = await prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: { name, email, phone, passwordHash, role: "STAFF" },
        });
        return tx.staff.create({
          data: { userId: user.id, shopId: shop.id, title },
          include: { user: { select: { id: true, name: true, email: true, phone: true } } },
        });
      });
      res.status(201).json({ staff });
    } catch (e) {
      if (isUniqueError(e)) throw new AppError(409, "EMAIL_TAKEN", "Email already registered");
      throw e;
    }
  })
);

export default router;
