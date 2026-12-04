import { Request, Response, NextFunction } from "express";
import { verifyAccessToken, verifyToken } from "../utils/jwt.js";
import { AppError } from "./errorHandler.js";
import prisma from "../config/db.js";
import { Role } from "@prisma/client";

export async function authenticate(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    // 1. Prefer httpOnly access_token cookie
    // 2. Fall back to Authorization: Bearer <token> (legacy / API clients)
    const cookieToken: string | undefined = req.cookies?.access_token;
    const bearerToken = req.headers.authorization?.replace(/^Bearer\s+/i, "").trim();
    const raw = cookieToken || bearerToken;

    if (!raw) {
      throw new AppError("Authentication required", 401);
    }

    // Try new access-token format first, then legacy format
    let userId: string;
    try {
      const decoded = verifyAccessToken(raw);
      userId = decoded.sub;
    } catch {
      // Legacy single-secret token (pre-Phase 4 clients)
      const decoded = verifyToken(raw);
      userId = decoded.id;
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, name: true, role: true, status: true },
    });

    if (!user) {
      throw new AppError("User not found", 401);
    }

    // requireActiveUser parity: a disabled account never passes, even with a
    // valid token. Mock users without a status field pass through.
    if ((user as { status?: string }).status === "DISABLED") {
      throw new AppError("This account has been disabled.", 403, "ACCOUNT_DISABLED");
    }

    req.user = user;
    next();
  } catch (err) {
    if (err instanceof AppError) return next(err);
    next(new AppError("Invalid or expired token", 401));
  }
}

export function requireRole(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user || !roles.includes(req.user.role)) {
      return next(new AppError("Insufficient permissions", 403));
    }
    next();
  };
}

