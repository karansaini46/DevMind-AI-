import request from "supertest";
import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { app } from "../app";
import { prisma } from "../lib/prisma";

vi.mock("../lib/prisma", () => ({
  prisma: {
    $queryRaw: vi.fn(),
  },
}));

const queryRaw = prisma.$queryRaw as unknown as Mock;

describe("health routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns ok for basic liveness check", async () => {
    const response = await request(app).get("/health");

    expect(response.status).toBe(200);
    expect(response.body.status).toBe("ok");
  });

  it("pings PostgreSQL on /health/db and returns 200 when connected", async () => {
    queryRaw.mockResolvedValueOnce([{ "?column?": 1 }]);

    const response = await request(app).get("/health/db");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      status: "ok",
      database: "connected",
      uptime: expect.any(Number),
    });
    expect(queryRaw).toHaveBeenCalledTimes(1);
  });

  it("returns 503 on /health/db when the database query fails", async () => {
    queryRaw.mockRejectedValueOnce(new Error("connection error"));

    const response = await request(app).get("/health/db");

    expect(response.status).toBe(503);
    expect(response.body).toEqual({
      message: "Database unavailable",
    });
  });
});
