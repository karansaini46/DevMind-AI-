import { Router } from "express";
import { prisma } from "../lib/prisma";
import { createRateLimiter } from "../middleware/rate-limit";
import { AppError } from "../utils/app-error";
import { asyncHandler } from "../utils/async-handler";

export const healthRouter = Router();

const dbHealthRateLimiter = createRateLimiter({
  keyPrefix: "health-db",
  windowMs: 60 * 1000,
  maxRequests: 30,
});

healthRouter.get("/", (_request, response) => {
  response.status(200).json({
    status: "ok",
    uptime: process.uptime(),
  });
});

healthRouter.get(
  "/db",
  dbHealthRateLimiter,
  asyncHandler(async (_request, response) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
    } catch {
      throw new AppError("Database unavailable", 503);
    }

    response.status(200).json({
      status: "ok",
      database: "connected",
      uptime: process.uptime(),
    });
  }),
);
