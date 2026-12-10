import bcrypt from "bcrypt";
import { randomBytes, createHash } from "crypto";
import type { Response } from "express";
import prisma from "../config/db.js";
import { generateToken, issueAccessToken, issueRefreshToken, verifyRefreshToken } from "../utils/jwt.js";
import { AppError } from "../middleware/errorHandler.js";
import env from "../config/env.js";
import { Role, AuthProvider, UserStatus, EmailTokenType } from "@prisma/client";
import { sendVerificationEmail, sendResetEmail } from "./mail.service.js";
import { withThrottle, withThrottleMeta } from "./throttle.service.js";
import { assignDefaultFreePlan, ensureActiveSubscription } from "./subscription.service.js";
import logger from "../utils/logger.js";

const SALT_ROUNDS = 12;
const isProd = env.NODE_ENV === "production";

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const randomToken = () => randomBytes(32).toString("hex");

interface RegisterInput {
  email: string;
  password: string;
  name: string;
  role: Role;
}

interface LoginInput {
  email: string;
  password: string;
}

// ── Cookie helpers ─────────────────────────────────────────────────────────────

function setAccessCookie(res: Response, token: string): void {
  res.cookie("access_token", token, {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/",
    maxAge: env.ACCESS_TOKEN_TTL_MINUTES * 60 * 1000,
  });
}

function setRefreshCookie(res: Response, token: string): void {
  res.cookie("refresh_token", token, {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/api/v1/auth",   // scope to the versioned auth namespace only
    maxAge: env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
  });
}

export function clearAuthCookies(res: Response): void {
  res.clearCookie("access_token", { path: "/" });
  res.clearCookie("refresh_token", { path: "/api/v1/auth" });
}

// ── Refresh-token DB helpers ───────────────────────────────────────────────────

interface SessionMeta {
  userAgent?: string;
  ip?: string;
}

/** Persist a refresh token and set both cookies on `res`. */
export async function issueSession(
  res: Response,
  userId: string,
  email: string,
  verified: boolean,
  meta: SessionMeta = {},
): Promise<void> {
  // Housekeeping: drop this user's expired refresh tokens before adding a new one.
  await prisma.refreshToken.deleteMany({ where: { userId, expiresAt: { lt: new Date() } } });

  const rawRefresh = randomToken();
  const expiresAt = new Date(
    Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
  );

  const { id: jti } = await prisma.refreshToken.create({
    data: {
      userId,
      tokenHash: sha256(rawRefresh),
      expiresAt,
      userAgent: meta.userAgent,
      ip: meta.ip,
    },
    select: { id: true },
  });

  // touchLastLogin parity — audit trail of the most recent successful login.
  await prisma.user
    .update({ where: { id: userId }, data: { lastLoginAt: new Date() } })
    .catch(() => undefined);

  const accessToken = issueAccessToken({ sub: userId, email, verified });
  const refreshToken = issueRefreshToken({ sub: userId, jti });

  setAccessCookie(res, accessToken);
  setRefreshCookie(res, refreshToken);
}

// ── Email token helpers ───────────────────────────────────────────────────────

const issueEmailToken = async (userId: string, type: EmailTokenType) => {
  const ttlHours = type === EmailTokenType.VERIFY ? env.EMAIL_VERIFICATION_TTL_HOURS : env.PASSWORD_RESET_TTL_HOURS;
  const token = randomToken();
  await prisma.emailToken.create({
    data: {
      userId,
      type,
      tokenHash: sha256(token),
      expiresAt: new Date(Date.now() + ttlHours * 3_600_000),
    },
  });
  return token;
};

const findValidEmailToken = async (token: string, type: EmailTokenType) => {
  const record = await prisma.emailToken.findUnique({ where: { tokenHash: sha256(token) } });
  if (!record || record.type !== type || record.usedAt || record.expiresAt < new Date()) {
    return null;
  }
  return record;
};

const markEmailTokenUsed = async (id: string) => {
  await prisma.emailToken.update({ where: { id }, data: { usedAt: new Date() } });
};

// ── Public service functions ───────────────────────────────────────────────────

export async function register({ email, password, name, role }: RegisterInput) {
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    throw new AppError("Email already registered", 409);
  }

  const hashedPassword = await bcrypt.hash(password, SALT_ROUNDS);

  // Email signups start pending + unverified; the verification token releases
  // them to active on successful email verification.
  const user = await prisma.user.create({
    data: {
      email,
      password: hashedPassword,
      name,
      role,
      emailVerified: false,
      authProvider: AuthProvider.EMAIL,
      status: UserStatus.PENDING,
    },
    select: { id: true, email: true, name: true, role: true },
  });

  // Default plan provisioning commits with signup — auth-service parity: if it
  // fails, no half-registered account is left behind.
  try {
    await assignDefaultFreePlan(user.id, "SIGNUP");
  } catch (error) {
    await prisma.user.delete({ where: { id: user.id } }).catch(() => undefined);
    throw error;
  }

  // Throttled per (verify_email, address) — auth-service sendThrottled parity.
  await withThrottle({ feature: "verify_email", subject: email }, async () => {
    const verifyToken = await issueEmailToken(user.id, EmailTokenType.VERIFY);
    const delivered = await sendVerificationEmail(user, verifyToken);
    logger.info(
      { email: user.email, delivered },
      delivered
        ? "register: verification email dispatched"
        : "register: user created but verification email was NOT delivered (mail skipped/failed — see earlier mail log line)",
    );
  });

  // Keep legacy token in response body for backwards compat; cookies are now also set
  const token = generateToken({ id: user.id, role: user.role });

  return { user, token };
}

export async function login(
  { email, password }: LoginInput,
  res: Response,
  meta: SessionMeta = {},
) {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    throw new AppError("Invalid email or password", 401);
  }

  const valid = await bcrypt.compare(password, user.password);
  if (!valid) {
    throw new AppError("Invalid email or password", 401);
  }

  if (user.status === UserStatus.PENDING || user.emailVerified === false) {
    throw new AppError("Please verify your email before logging in. Check your inbox for the verification link.", 403, "EMAIL_NOT_VERIFIED");
  }
  if (user.status === UserStatus.DISABLED) {
    throw new AppError("This account has been disabled.", 403, "ACCOUNT_DISABLED");
  }

  // Legacy accounts that predate plan provisioning get a Free subscription on
  // first login — auth-service parity. Never blocks the login itself.
  await ensureActiveSubscription(user.id).catch(() => undefined);

  // Issue cookie-based session
  await issueSession(res, user.id, user.email, user.emailVerified, meta);

  // Also return the legacy token for any clients that read it from the body
  const token = generateToken({ id: user.id, role: user.role });

  return {
    user: { id: user.id, email: user.email, name: user.name, role: user.role },
    token,
  };
}

export async function getMe(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, name: true, role: true, createdAt: true },
  });
  if (!user) throw new AppError("User not found", 404);
  return user;
}

export async function verifyEmail(token: string, res: Response, meta: SessionMeta = {}) {
  const record = await findValidEmailToken(token, EmailTokenType.VERIFY);
  if (!record) {
    throw new AppError("This verification link is invalid, expired or already used.", 400);
  }
  await markEmailTokenUsed(record.id);

  const user = await prisma.user.findUnique({ where: { id: record.userId } });
  if (!user) throw new AppError("User not found", 404);

  await prisma.user.update({
    where: { id: user.id },
    data: { emailVerified: true, status: user.status === UserStatus.PENDING ? UserStatus.ACTIVE : user.status },
  });

  // Auto-login on verify — issue cookie session
  await issueSession(res, user.id, user.email, true, meta);

  return user;
}

export async function resendVerification(email: string) {
  // Throttle reserves for every submitted address (even ones with no account),
  // so a 429 can never be used to tell registered and unregistered emails apart.
  const { throttle } = await withThrottleMeta({ feature: "resend_verification", subject: email }, async () => {
    const user = await prisma.user.findUnique({ where: { email } });
    if (user && !user.emailVerified) {
      const token = await issueEmailToken(user.id, EmailTokenType.VERIFY);
      const delivered = await sendVerificationEmail(user, token);
      logger.info({ email, delivered }, "resend-verification: email dispatched");
    } else {
      // Same response either way (anti-enumeration); only the server log differs.
      logger.info({ email }, "resend-verification: skipped (unknown or already-verified address)");
    }
    return true;
  });
  return throttle;
}

export async function requestPasswordReset(email: string) {
  const { throttle } = await withThrottleMeta({ feature: "password_reset", subject: email }, async () => {
    const user = await prisma.user.findUnique({ where: { email } });
    if (user && user.status === UserStatus.ACTIVE) {
      const token = await issueEmailToken(user.id, EmailTokenType.RESET);
      const delivered = await sendResetEmail(user, token);
      logger.info({ email, delivered }, "forgot-password: reset email dispatched");
    } else {
      // Same response either way (anti-enumeration); only the server log differs.
      logger.info({ email }, "forgot-password: skipped (unknown or inactive address)");
    }
    return true;
  });
  return throttle;
}

export async function resetPassword({ token, password }: { token: string; password: string }) {
  const record = await findValidEmailToken(token, EmailTokenType.RESET);
  if (!record) {
    throw new AppError("This reset link is invalid, expired or already used.", 400);
  }
  await markEmailTokenUsed(record.id);

  const hashedPassword = await bcrypt.hash(password, SALT_ROUNDS);
  const user = await prisma.user.update({ where: { id: record.userId }, data: { password: hashedPassword } });

  // Auth-service semantics: a password reset logs out every session.
  await prisma.refreshToken.updateMany({
    where: { userId: record.userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });

  return user;
}

/**
 * Rotate a refresh token: revoke the old DB row; if reuse attack detected
 * (already-revoked token replayed), revoke ALL tokens for that user.
 * Returns false if the token is invalid/expired (caller should clear cookies).
 */
export async function rotateSession(
  refreshTokenJwt: string,
  res: Response,
  meta: SessionMeta = {},
): Promise<boolean> {
  let payload: { sub: string; jti: string };
  try {
    payload = verifyRefreshToken(refreshTokenJwt);
  } catch {
    return false;
  }

  const { sub: userId, jti } = payload;

  const dbToken = await prisma.refreshToken.findFirst({
    where: { id: jti, userId },
  });

  if (!dbToken) return false;

  // Reuse attack: token was already revoked — nuke all sessions for this user
  if (dbToken.revokedAt) {
    await prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    clearAuthCookies(res);
    return false;
  }

  // Check expiry
  if (dbToken.expiresAt < new Date()) {
    clearAuthCookies(res);
    return false;
  }

  // Revoke only an active, unexpired token. The conditional update makes this
  // the single atomic winner when two refresh requests arrive together.
  const revokeResult = await prisma.refreshToken.updateMany({
    where: {
      id: jti,
      userId,
      revokedAt: null,
      expiresAt: { gt: new Date() },
    },
    data: { revokedAt: new Date() },
  });

  if (revokeResult.count !== 1) {
    clearAuthCookies(res);
    return false;
  }

  // Find user and issue new session
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, email: true, emailVerified: true } });
  if (!user) {
    clearAuthCookies(res);
    return false;
  }

  await issueSession(res, user.id, user.email, user.emailVerified, meta);
  return true;
}

/**
 * Logout: revoke the refresh token DB row (if present) and clear cookies.
 */
export async function endSession(refreshTokenJwt: string | undefined, res: Response): Promise<void> {
  if (refreshTokenJwt) {
    try {
      const payload = verifyRefreshToken(refreshTokenJwt);
      // Auth-service semantics: logout revokes EVERY session for the refresh-token owner.
      await prisma.refreshToken.updateMany({
        where: { userId: payload.sub, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    } catch {
      // token invalid — still clear cookies
    }
  }
  clearAuthCookies(res);
}

