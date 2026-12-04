import rateLimit from "express-rate-limit";
import type { Request } from "express";
import env from "../config/env.js";
import { fail } from "../core/response.js";

interface RateLimiterOptions {
  skip?: (req: Request) => boolean;
}

function createRateLimiter(windowMs: number, max: number, message: string, options: RateLimiterOptions = {}) {
  return rateLimit({
    windowMs,
    max,
    skip: options.skip,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res, next, options) => {
      const resetTime = (req as unknown as { rateLimit?: { resetTime?: Date } }).rateLimit?.resetTime;
      const retryAfterMs = resetTime ? Math.max(0, resetTime.getTime() - Date.now()) : windowMs;
      const retryAfterSeconds = Math.max(1, Math.ceil(retryAfterMs / 1000));
      res.set("Retry-After", String(retryAfterSeconds));
      return fail(req, res, {
        status: options.statusCode,
        message: `${message} Try again in ${retryAfterSeconds} seconds.`,
        code: "TOO_MANY_REQUESTS",
      });
    },
  });
}

export const apiRateLimiter = createRateLimiter(
  env.API_RATE_LIMIT_WINDOW_MS,
  env.API_RATE_LIMIT_MAX,
  "Too many requests. Please try again later.",
  // Refresh has its own narrowly scoped limiter below. It must not inherit the
  // broad API quota because a transient 429 here would otherwise end a session.
  { skip: (req) => req.path === "/v1/auth/refresh" || req.path === "/v1/auth/me" },
);

export const authRateLimiter = createRateLimiter(
  env.AUTH_RATE_LIMIT_WINDOW_MS,
  env.AUTH_RATE_LIMIT_MAX,
  "Too many authentication attempts. Please try again later.",
);

/** Auth-service parity: a softer tier for low-risk auth routes (register, verify, logout, me, oauth). */
export const authGeneralRateLimiter = createRateLimiter(
  env.AUTH_RATE_LIMIT_WINDOW_MS,
  env.AUTH_RATE_LIMIT_MAX_GENERAL,
  "Too many requests. Please try again later.",
);

/** Authenticated session checks and refreshes are legitimate background traffic, but still capped against abuse. */
export const sessionRateLimiter = createRateLimiter(
  60_000,
  300,
  "Too many session requests. Please try again later.",
);

export const uploadRateLimiter = createRateLimiter(
  env.UPLOAD_RATE_LIMIT_WINDOW_MS,
  env.UPLOAD_RATE_LIMIT_MAX,
  "Upload rate limit exceeded. Please slow down and try again.",
);
