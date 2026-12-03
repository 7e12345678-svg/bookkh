import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import helmet from "helmet";
import { env } from "./env";
import authRoutes from "./modules/auth/auth.routes";
import shopRoutes from "./modules/shops/shop.routes";
import serviceRoutes from "./modules/services/service.routes";
import staffRoutes from "./modules/staff/staff.routes";
import availabilityRoutes from "./modules/availability/availability.routes";
import bookingRoutes, { shopBookings } from "./modules/bookings/booking.routes";
import telegramRoutes from "./modules/telegram/telegram.routes";
import { authenticate, requireRole } from "./middleware/auth";
import { errorHandler, notFound } from "./middleware/error";

export const app = express();

app.use(helmet());
app.use(cors({ origin: env.CLIENT_URL, credentials: true }));
app.use(express.json({ limit: "100kb" }));
app.use(cookieParser());

app.get("/health", (_req, res) => res.json({ status: "ok" }));

app.use("/auth", authRoutes);
app.use("/shops", shopRoutes);
app.use("/shops", shopBookings);
app.use("/services", serviceRoutes);
app.use("/staff", staffRoutes);
app.use("/availability", availabilityRoutes);
app.use("/bookings", bookingRoutes);
app.use("/telegram", telegramRoutes);

app.get("/owner/ping", authenticate, requireRole("OWNER"), (req, res) => {
  res.json({ message: "Hello owner", userId: req.user!.id });
});

app.use(notFound);
app.use(errorHandler);
