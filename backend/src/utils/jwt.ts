import jwt from "jsonwebtoken";
import env from "../config/env.js";

// ── Legacy (single-secret) ────────────────────────────────────────────────────
export interface JwtPayload {
  id: string;
  role: string;
}

/** @deprecated Use issueAccessToken / issueRefreshToken instead */
export function generateToken(payload: JwtPayload): string {
  return jwt.sign(payload, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions["expiresIn"],
  });
}

/** @deprecated Use verifyAccessToken / verifyRefreshToken instead */
export function verifyToken(token: string): JwtPayload {
  return jwt.verify(token, env.JWT_SECRET) as JwtPayload;
}

// ── Access token (short-lived) ────────────────────────────────────────────────
export interface AccessPayload {
  sub: string;
  email: string;
  verified: boolean;
}

export function issueAccessToken(payload: AccessPayload): string {
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, {
    expiresIn: `${env.ACCESS_TOKEN_TTL_MINUTES}m`,
  });
}

export function verifyAccessToken(token: string): AccessPayload {
  return jwt.verify(token, env.JWT_ACCESS_SECRET) as AccessPayload;
}

// ── Refresh token (long-lived) ────────────────────────────────────────────────
export interface RefreshPayload {
  sub: string;
  jti: string; // unique token id — matches the DB row id
}

export function issueRefreshToken(payload: RefreshPayload): string {
  return jwt.sign(payload, env.JWT_REFRESH_SECRET, {
    expiresIn: `${env.REFRESH_TOKEN_TTL_DAYS}d`,
  });
}

export function verifyRefreshToken(token: string): RefreshPayload {
  return jwt.verify(token, env.JWT_REFRESH_SECRET) as RefreshPayload;
}
