import type { Request, Response } from "express";

const buildMeta = (req: Request) => ({
  timestamp: new Date().toISOString(),
  path: req.originalUrl ?? null,
  requestId: req.requestId ?? null,
});

export const ok = (
  req: Request,
  res: Response,
  options: { data?: unknown; message?: string; status?: number } = {},
) => {
  const { data = null, message = "Success", status = 200 } = options;
  res.status(status).json({ success: true, message, data, meta: buildMeta(req) });
};

export const created = (req: Request, res: Response, options: { data?: unknown; message?: string } = {}) => {
  const { data = null, message = "Resource created" } = options;
  res.status(201).json({ success: true, message, data, meta: buildMeta(req) });
};

export const fail = (
  req: Request,
  res: Response,
  options: { status: number; message: string; code: string; details?: unknown },
) => {
  res.status(options.status).json({
    success: false,
    message: options.message,
    error: { code: options.code, message: options.message, details: options.details ?? null },
    meta: buildMeta(req),
  });
};
