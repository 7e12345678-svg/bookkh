import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import helmet from "helmet";
import { env } from "./env";
import authRoutes from "./modules/auth/auth.routes";
import { authenticate, requireRole } from "./middleware/auth";
import { errorHandler, notFound } from "./middleware/error";

export const app = express();

app.use(helmet());
app.use(cors({ origin: env.CLIENT_URL, credentials: true })); // credentials: allow cookies
app.use(express.json({ limit: "100kb" }));
app.use(cookieParser());

app.get("/health", (_req, res) => res.json({ status: "ok" }));

app.use("/auth", authRoutes);

// RBAC example: only OWNER can access
app.get("/owner/ping", authenticate, requireRole("OWNER"), (req, res) => {
  res.json({ message: "Hello owner", userId: req.user!.id });
});

app.use(notFound);
app.use(errorHandler);
