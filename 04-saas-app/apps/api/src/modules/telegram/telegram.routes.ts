import { Router } from "express";
import { randomBytes } from "crypto";
import { prisma } from "../../lib/prisma";
import { env } from "../../env";
import { AppError } from "../../lib/errors";
import { asyncHandler } from "../../lib/asyncHandler";
import { authenticate } from "../../middleware/auth";
import { getBotUsername } from "../../lib/telegram";

const router = Router();
const LINK_TTL_MIN = 10;

// POST /telegram/link -> returns a t.me deep link valid for 10 minutes
router.post(
  "/link",
  authenticate,
  asyncHandler(async (req, res) => {
    if (!env.TELEGRAM_BOT_TOKEN) {
      throw new AppError(503, "TELEGRAM_DISABLED", "Telegram is not configured");
    }
    const username = await getBotUsername();
    const userId = req.user!.id;

    await prisma.telegramLink.deleteMany({
      where: { OR: [{ userId }, { expiresAt: { lt: new Date() } }] },
    });
    const code = randomBytes(9).toString("base64url");
    await prisma.telegramLink.create({
      data: { code, userId, expiresAt: new Date(Date.now() + LINK_TTL_MIN * 60_000) },
    });

    res.status(201).json({
      url: `https://t.me/${username}?start=${code}`,
      expiresInMinutes: LINK_TTL_MIN,
    });
  })
);

// GET /telegram/status
router.get(
  "/status",
  authenticate,
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: { telegramId: true },
    });
    res.json({ linked: Boolean(user?.telegramId) });
  })
);

// DELETE /telegram/link -> disconnect
router.delete(
  "/link",
  authenticate,
  asyncHandler(async (req, res) => {
    await prisma.user.update({ where: { id: req.user!.id }, data: { telegramId: null } });
    res.json({ ok: true });
  })
);

export default router;
