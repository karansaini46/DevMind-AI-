import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { errorHandler } from "../middleware/error-handler";
import { createRateLimiter } from "../middleware/rate-limit";
import { AppError } from "../utils/app-error";

function createTestApp() {
  const app = express();
  const limiter = createRateLimiter({
    keyPrefix: "test-limit",
    windowMs: 60_000,
    maxRequests: 2,
    skipInTest: false,
  });

  app.get("/limited", limiter, (_req, res) => {
    res.status(200).json({ ok: true });
  });

  app.get("/zod", () => {
    z.object({ count: z.number() }).parse({ count: "bad" });
  });

  app.get("/app-error", () => {
    throw new AppError("Conflict happened", 409);
  });

  app.get("/prisma/:code", (req) => {
    const error = new Error("Prisma failure") as Error & { name: string; code: string };
    error.name = "PrismaClientKnownRequestError";
    error.code = req.params.code;
    throw error;
  });

  app.get("/unexpected", () => {
    throw new Error("Sensitive stack trace message");
  });

  app.use(errorHandler);
  return app;
}

describe("errorHandler and rate limiter", () => {
  it("maps ZodError, AppError, Prisma errors, and unexpected errors cleanly", async () => {
    const app = createTestApp();

    const zodRes = await request(app).get("/zod");
    expect(zodRes.status).toBe(400);
    expect(zodRes.body.message).toBe("Validation failed");

    const appRes = await request(app).get("/app-error");
    expect(appRes.status).toBe(409);
    expect(appRes.body).toEqual({ message: "Conflict happened" });

    const p2023Res = await request(app).get("/prisma/P2023");
    expect(p2023Res.status).toBe(400);
    expect(p2023Res.body).toEqual({ message: "Invalid identifier format" });

    const p2002Res = await request(app).get("/prisma/P2002");
    expect(p2002Res.status).toBe(409);

    const p2025Res = await request(app).get("/prisma/P2025");
    expect(p2025Res.status).toBe(404);

    const unexpectedRes = await request(app).get("/unexpected");
    expect(unexpectedRes.status).toBe(500);
    expect(unexpectedRes.body).toEqual({ message: "Internal server error" });
  });

  it("enforces rate limits with 429 and Retry-After header", async () => {
    const app = createTestApp();

    expect((await request(app).get("/limited")).status).toBe(200);
    expect((await request(app).get("/limited")).status).toBe(200);

    const blocked = await request(app).get("/limited");
    expect(blocked.status).toBe(429);
    expect(blocked.headers["retry-after"]).toBeDefined();
  });
});
