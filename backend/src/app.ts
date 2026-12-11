import "dotenv/config";
import express from "express";
import path from "node:path";
import { createServer } from "http";
import { Server } from "socket.io";
import cors from "cors";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import compression from "compression";
import env from "./config/env.js";
import prisma from "./config/db.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";
import { apiRateLimiter } from "./middleware/rateLimit.js";
import { requestContext } from "./middleware/requestContext.js";
import { requestLogger } from "./core/request-logger.js";
import { setupSocket } from "./socket/index.js";
import logger from "./utils/logger.js";
import { installCrashHandlers } from "./utils/crash-handler.js";
import { logMailConfig } from "./services/mail.service.js";
import { logAIConfig } from "./services/ai/ai.factory.js";

// Must be registered first: only uncaughtException can kill the process mid-startup.
installCrashHandlers();

import authRoutes from "./routes/auth.routes.js";
import oauthRoutes from "./routes/oauth.routes.js";
import quizRoutes from "./routes/quiz.routes.js";
import questionRoutes from "./routes/question.routes.js";
import attemptRoutes from "./routes/attempt.routes.js";
import leaderboardRoutes from "./routes/leaderboard.routes.js";
import uploadRoutes from "./routes/upload.routes.js";
import plansRoutes from "./routes/plans.routes.js";
import aiRoutes from "./routes/ai.routes.js";
import teacherRoutes from "./routes/teacher.routes.js";
import shareRoutes from "./routes/share.routes.js";

const app = express();

// The API is sometimes opened directly (for example, /api/health during a
// deployment check). Serve the same recognizable icon at the origin so the
// browser never falls back to a cached/proxy favicon from another service.
const brandFavicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none"><rect width="64" height="64" rx="14" fill="#111214"/><path d="M18 46L30 16H34L46 46H40.5L37.6 38.2H26.4L23.5 46H18ZM28 33.8H36L32 22.8L28 33.8Z" fill="#FFFFFF"/><circle cx="48" cy="18" r="5" fill="#D96B27" stroke="#111214" stroke-width="2"/></svg>`;

app.get("/favicon.ico", (_req, res) => {
  res.setHeader("Cache-Control", "public, max-age=86400");
  res.type("image/svg+xml").send(brandFavicon);
});

// CORS allow-list: CORS_ORIGIN may hold a comma-separated list. In development
// any loopback origin is accepted on any port (Vite bumps 5173 → 5174 when the
// port is busy, and 127.0.0.1 vs localhost are different origins). Production
// stays strict.
const allowedOrigins = Array.from(
  new Set(
    [...env.CORS_ORIGIN.split(","), env.FRONTEND_URL]
      .map((origin) => origin.trim().replace(/\/$/, ""))
      .filter(Boolean),
  ),
);

const isLoopbackOrigin = (origin: string): boolean =>
  /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin);

const isOriginAllowed = (origin: string | undefined): boolean => {
  if (!origin) return true; // same-origin / non-browser clients send no Origin
  const normalized = origin.replace(/\/$/, "");
  if (allowedOrigins.includes(normalized)) return true;
  return env.NODE_ENV !== "production" && isLoopbackOrigin(normalized);
};

// Rejected origins get no CORS headers (the browser blocks the response). They
// must NOT throw: throwing from the CORS callback surfaces as a 500, which is
// what previously flooded the logs with "CORS origin not allowed".
const corsOrigin = (origin: string | undefined, callback: (err: Error | null, allowed?: boolean) => void) => {
  const allowed = isOriginAllowed(origin);
  if (!allowed) {
    logger.warn({ origin, allowedOrigins }, "CORS origin rejected");
  }
  callback(null, allowed);
};

const server = createServer(app);

if (env.TRUST_PROXY) {
  app.set("trust proxy", 1);
}

// Socket.io
const io = new Server(server, {
  cors: { origin: corsOrigin, methods: ["GET", "POST"], credentials: true },
  pingInterval: 25_000,
  pingTimeout: 60_000,
});
setupSocket(io);

// Middleware
app.use(requestContext);
app.use(helmet());
app.use(compression());
app.use(
  cors({
    origin: corsOrigin,
    credentials: true,
  })
);
app.use(cookieParser());
app.use(express.json({ limit: env.JSON_BODY_LIMIT }));
app.use(express.urlencoded({ extended: true, limit: env.URLENCODED_BODY_LIMIT }));
app.use(requestLogger);

app.use("/api", apiRateLimiter);

// Static files for uploads. env.UPLOAD_DIR is already absolute; it lives under
// backend/ in dev but may point elsewhere in production.
app.use(
  "/uploads",
  express.static(env.UPLOAD_DIR, {
    setHeaders: (res, filePath) => {
      // The frontend may be served from a different origin (Vite 5173 → API
      // 4000, or Vercel → Railway). Helmet's default "same-origin" CORP blocks
      // those <img> requests, so uploads opt into cross-origin embedding.
      res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
      // Legacy uploads saved with phone extensions like .jfif are not in the
      // standard MIME table; serve them as JPEG so previews keep working.
      const ext = path.extname(filePath).toLowerCase();
      if (ext === ".jfif" || ext === ".jpe") {
        res.setHeader("Content-Type", "image/jpeg");
      }
    },
  }),
);

// API routes
// Versioned API (auth-service parity: /api/v1/...)
app.use("/api/v1/auth", authRoutes);
// Google OAuth lives under its own namespace (root-repo parity) and is the
// redirect URI registered in Google Cloud Console.
app.use("/api/v1/oauth", oauthRoutes);
app.use("/api/v1/quizzes", quizRoutes);
app.use("/api/v1", questionRoutes);
app.use("/api/v1", attemptRoutes);
app.use("/api/v1/quizzes", leaderboardRoutes);
app.use("/api/v1/upload", uploadRoutes);
app.use("/api/v1", plansRoutes);
app.use("/api/v1/teacher", teacherRoutes);
app.use("/api/v1/share", shareRoutes);
app.use("/api/v1/ai", aiRoutes);

// Health check
app.get("/api/health", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({
      status: "ok",
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.round(process.uptime()),
    });
  } catch {
    res.status(503).json({
      status: "degraded",
      timestamp: new Date().toISOString(),
    });
  }
});

// Error handler
app.use(notFoundHandler);
app.use(errorHandler);

// Start server
server.listen(env.PORT, () => {
  logger.info({ port: env.PORT }, "Server started");
  // One-shot email diagnostics: says up front whether verification/reset mail
  // can be delivered (missing keys, bad Brevo credentials, unverified sender).
  void logMailConfig();
  logAIConfig();
});

function shutdown(signal: "SIGINT" | "SIGTERM"): void {
  logger.info({ signal }, "Shutting down server");
  io.close(() => {
    server.close(async (error) => {
      await prisma.$disconnect();
      if (error) {
        logger.error({ err: error }, "Error while closing HTTP server");
        process.exit(1);
      }
      logger.info("HTTP server closed");
      process.exit(0);
    });
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

export default app;
