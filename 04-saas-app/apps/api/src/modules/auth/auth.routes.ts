import { Router, Response } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import rateLimit from "express-rate-limit";
import { Role } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { env } from "../../env";
import { AppError } from "../../lib/errors";
import { asyncHandler } from "../../lib/asyncHandler";
import { validate } from "../../middleware/validate";
import { authenticate } from "../../middleware/auth";
import { loginSchema, registerSchema } from "./auth.schema";

const router = Router();

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
// Dummy hash keeps response time similar when the email does not exist
const DUMMY_HASH = bcrypt.hashSync("dummy-password", 12);

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "Too many attempts, try again later" } },
});

function setAuthCookie(res: Response, user: { id: string; role: Role }) {
  const token = jwt.sign({ role: user.role }, env.JWT_SECRET, {
    subject: user.id,
    expiresIn: "7d",
  });
  res.cookie("token", token, {
    httpOnly: true, // JavaScript in the browser cannot read it (XSS protection)
    secure: env.NODE_ENV === "production",
    sameSite: "lax", // basic CSRF protection
    maxAge: SEVEN_DAYS_MS,
  });
}

const publicUser = {
  id: true,
  email: true,
  name: true,
  phone: true,
  role: true,
  createdAt: true,
} as const;

// POST /auth/register
router.post(
  "/register",
  authLimiter,
  validate(registerSchema),
  asyncHandler(async (req, res) => {
    const { name, email, password, phone, role } = req.body;

    const exists = await prisma.user.findUnique({ where: { email } });
    if (exists) throw new AppError(409, "EMAIL_TAKEN", "Email already registered");

    const passwordHash = await bcrypt.hash(password, 12);
    const user = await prisma.user.create({
      data: { name, email, phone, role, passwordHash },
      select: publicUser,
    });

    setAuthCookie(res, user);
    res.status(201).json({ user });
  })
);

// POST /auth/login
router.post(
  "/login",
  authLimiter,
  validate(loginSchema),
  asyncHandler(async (req, res) => {
    const { email, password } = req.body;

    const found = await prisma.user.findUnique({ where: { email } });
    const ok = await bcrypt.compare(password, found?.passwordHash ?? DUMMY_HASH);
    if (!found || !found.passwordHash || !ok) {
      throw new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password");
    }

    setAuthCookie(res, found);
    const { passwordHash: _ph, googleId: _g, telegramId: _t, updatedAt: _u, ...user } = found;
    res.json({ user });
  })
);

// POST /auth/logout
router.post("/logout", (_req, res) => {
  res.clearCookie("token", {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax",
  });
  res.json({ ok: true });
});

// GET /auth/me
router.get(
  "/me",
  authenticate,
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({ where: { id: req.user!.id }, select: publicUser });
    if (!user) throw new AppError(401, "UNAUTHORIZED", "User no longer exists");
    res.json({ user });
  })
);

export default router;
