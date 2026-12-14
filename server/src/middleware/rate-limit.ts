import type { Request, RequestHandler } from "express";
import { AppError } from "../utils/app-error";
import { env } from "../utils/env";

interface RateLimitOptions {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
  keyByUser?: boolean;
  skipInTest?: boolean;
}

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

const maxTrackedKeys = 10_000;

export function createRateLimiter({
  windowMs,
  maxRequests,
  keyPrefix,
  keyByUser = false,
  skipInTest = true,
}: RateLimitOptions): RequestHandler {
  const store = new Map<string, RateLimitEntry>();
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of store.entries()) {
      if (entry.resetAt <= now) {
        store.delete(key);
      }
    }
  }, Math.max(windowMs, 60_000));
  cleanupTimer.unref();

  return (request, response, next) => {
    if (skipInTest && env.NODE_ENV === "test") {
      next();
      return;
    }

    const now = Date.now();
    const key = buildKey(request, keyPrefix, keyByUser);
    const existing = store.get(key);
    const entry =
      existing && existing.resetAt > now
        ? existing
        : { count: 0, resetAt: now + windowMs };

    if (!existing && store.size >= maxTrackedKeys) {
      for (const [candidateKey, candidateEntry] of store.entries()) {
        if (candidateEntry.resetAt <= now) {
          store.delete(candidateKey);
        }
      }

      if (store.size >= maxTrackedKeys) {
        const oldestKey = store.keys().next().value;
        if (oldestKey !== undefined) {
          store.delete(oldestKey);
        }
      }
    }

    entry.count += 1;
    store.set(key, entry);

    const remaining = Math.max(0, maxRequests - entry.count);
    const resetSeconds = Math.ceil((entry.resetAt - now) / 1000);

    response.setHeader("RateLimit-Limit", String(maxRequests));
    response.setHeader("RateLimit-Remaining", String(remaining));
    response.setHeader("RateLimit-Reset", String(resetSeconds));

    if (entry.count > maxRequests) {
      response.setHeader("Retry-After", String(Math.max(1, resetSeconds)));
      next(new AppError("Too many requests, please try again later", 429));
      return;
    }

    next();
  };
}

function buildKey(request: Request, keyPrefix: string, keyByUser: boolean) {
  if (keyByUser && request.user?.id) {
    return `${keyPrefix}:user:${request.user.id}`;
  }

  return `${keyPrefix}:ip:${request.ip || request.socket.remoteAddress || "unknown"}`;
}
