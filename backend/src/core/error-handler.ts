import type { ErrorRequestHandler, NextFunction, Request, Response } from "express";
import { ApiError } from "./api-error.js";
import { fail } from "./response.js";
import logger from "../utils/logger.js";
import env from "../config/env.js";
import { sendErrorEmail } from "../services/mail.service.js";
import prisma from "../config/db.js";

/** Fire-and-forget DB persistence — never blocks or breaks the response. */
const clip = (value: string | null | undefined, max: number): string | null => {
  if (!value) return null;
  return value.length > max ? `${value.slice(0, max)}…[truncated]` : value;
};

const writeErrorLog = (apiError: ApiError, err: unknown, req: Request) => {
  prisma.errorLog
    .create({
      data: {
        userId: req.user?.id ?? null,
        status: apiError.status,
        code: clip(apiError.code, 64) ?? "INTERNAL_ERROR",
        message: clip(apiError.message, 4000) ?? "Internal server error",
        details: (apiError.details ?? null) as never,
        // Stack traces/routes/user agents exceed MySQL VARCHAR limits — clip
        // before writing (schema columns are TEXT, this is a hard safety net).
        stack: clip((err as Error)?.stack, 8000),
        method: clip(req.method, 16),
        path: clip(req.originalUrl, 2000),
        requestId: clip(req.requestId, 64),
        userAgent: clip(req.headers["user-agent"] as string | undefined, 1000),
        ipAddress: clip(req.ip, 64),
      },
    })
    .catch((logErr) => logger.warn({ err: logErr }, "error_logs write failed"));
};

export interface ErrorWithStatus extends Error {
  status?: number;
  statusCode?: number;
  code?: string;
  details?: unknown;
  isOperational?: boolean;
  type?: string;
}

const resolveApiError = (error: unknown): ApiError => {
  if (error instanceof ApiError) return error;

  const err = error as ErrorWithStatus;
  const isOperational = err?.isOperational ?? false;
  const status = isOperational ? (err?.status ?? err?.statusCode ?? 500) : 500;
  const code = isOperational ? (err?.code ?? `HTTP_${status}`) : "INTERNAL_ERROR";
  const message = isOperational ? (err?.message ?? "Internal server error") : "Internal server error";
  const details = isOperational ? (err?.details ?? null) : null;

  if ((error as { name?: string }).name === "ZodError") {
    const issues = (error as { issues?: Array<{ path: PropertyKey[]; message: string }> }).issues ?? [];
    const detailList = issues.map((issue) => ({ field: issue.path.join("."), message: issue.message }));
    return new ApiError(422, "VALIDATION_ERROR", detailList.map((detail) => detail.message).join("\n") || "Validation failed", detailList);
  }
  if (err?.type === "entity.parse.failed") return new ApiError(400, "INVALID_JSON", "Request body is not valid JSON");
  if (err?.type === "entity.too.large") return new ApiError(413, "PAYLOAD_TOO_LARGE", "Request body exceeds the size limit");
  if (err?.type === "charset.unsupported") return new ApiError(415, "UNSUPPORTED_CHARSET", "Unsupported request body encoding");
  if (code === "P2002") return new ApiError(409, "DUPLICATE_VALUE", message);
  if (code === "P2025") return new ApiError(404, "NOT_FOUND", message);

  if (!isOperational) {
    return new ApiError(500, "INTERNAL_ERROR", "Internal server error", details);
  }
  return new ApiError(status, code, message, details);
};

export const errorHandler: ErrorRequestHandler = (err, req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  const apiError = resolveApiError(err);
  writeErrorLog(apiError, err, req);
  if (apiError.status >= 500) {
    logger.error(
      { requestId: req.requestId, method: req.method, path: req.originalUrl, statusCode: apiError.status, error: apiError.message, stack: (err as Error)?.stack },
      "Unexpected error",
    );

    // 5xx → ops alert email (fire-and-forget, ERROR_EMAIL_TO recipients).
    // Controlled 4xx traffic is normal, so it never pages anyone.
    void sendErrorEmail({
      subject: `${apiError.status} ${apiError.code} - ${req.method} ${req.originalUrl}`,
      body: [
        `Status:  ${apiError.status} ${apiError.code}`,
        `Time:    ${new Date().toISOString()}`,
        `Env:     ${env.NODE_ENV}`,
        `Method:  ${req.method ?? "n/a"}`,
        `Path:    ${req.originalUrl ?? "n/a"}`,
        `User ID: ${req.user?.id ?? "n/a"}`,
        `IP:      ${req.ip ?? "n/a"}`,
        `Agent:   ${(req.headers["user-agent"] as string | undefined) ?? "n/a"}`,
        `Req ID:  ${req.requestId ?? "n/a"}`,
        "",
        `Message: ${apiError.message ?? "n/a"}`,
        `Details: ${apiError.details ? JSON.stringify(apiError.details) : "n/a"}`,
        "",
        "Stack:",
        ((err as Error)?.stack ?? "n/a").split("\n").slice(0, 12).join("\n"),
      ].join("\n"),
    });
  } else {
    logger.warn({ requestId: req.requestId, method: req.method, path: req.originalUrl, statusCode: apiError.status, error: apiError.message }, "Operational error");
  }
  res.status(apiError.status).json({
    success: false,
    message: apiError.message,
    error: { code: apiError.code, message: apiError.message, details: apiError.details },
    meta: { timestamp: new Date().toISOString(), path: req.originalUrl ?? null, requestId: req.requestId ?? null },
  });
};
