import { Request, Response, NextFunction } from "express";
import * as authService from "../services/auth.service.js";
import * as oauthService from "../services/oauth.service.js";
import env from "../config/env.js";
import logger from "../utils/logger.js";
import { ok, created } from "../core/response.js";

export async function register(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await authService.register(req.body as Parameters<typeof authService.register>[0]);
    return created(req, res, { data: result });
  } catch (err) {
    next(err);
  }
}

export async function login(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const meta = {
      userAgent: req.headers["user-agent"],
      ip: req.ip,
    };
    const result = await authService.login(
      req.body as Parameters<typeof authService.login>[0],
      res,
      meta,
    );
    return ok(req, res, { data: result });
  } catch (err) {
    next(err);
  }
}

export async function getMe(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = await authService.getMe(req.user!.id);
    return ok(req, res, { data: user });
  } catch (err) {
    next(err);
  }
}

export async function verifyEmail(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const meta = {
      userAgent: req.headers["user-agent"],
      ip: req.ip,
    };
    const user = await authService.verifyEmail(req.body.token, res, meta);
    return ok(req, res, { data: { user } });
  } catch (err) {
    next(err);
  }
}

export async function resendVerification(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const throttle = await authService.resendVerification(req.body.email);
    return ok(req, res, { data: throttle, message: "If that email needs verification, a new link has been sent." });
  } catch (err) {
    next(err);
  }
}

export async function forgotPassword(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const throttle = await authService.requestPasswordReset(req.body.email);
    return ok(req, res, { data: throttle, message: "If an account exists for that email, a reset link has been sent." });
  } catch (err) {
    next(err);
  }
}

export async function resetPassword(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = await authService.resetPassword(req.body);
    return ok(req, res, { data: { user }, message: "Password updated. You can now log in with your new password." });
  } catch (err) {
    next(err);
  }
}

/** POST /auth/refresh — rotate the refresh token */
export async function refresh(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const refreshToken: string | undefined = req.cookies?.refresh_token;
    if (!refreshToken) {
      res.status(401).json({ success: false, message: "No refresh token provided" });
      return;
    }

    const meta = {
      userAgent: req.headers["user-agent"],
      ip: req.ip,
    };

    const rotated = await authService.rotateSession(refreshToken, res, meta);
    if (!rotated) {
      res.status(401).json({ success: false, message: "Refresh token invalid or expired. Please log in again." });
      return;
    }

    return ok(req, res, { message: "Session refreshed" });
  } catch (err) {
    next(err);
  }
}

/** POST /auth/logout — revoke refresh token + clear cookies */
export async function logout(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const refreshToken: string | undefined = req.cookies?.refresh_token;
    await authService.endSession(refreshToken, res);
    return ok(req, res, { message: "Logged out successfully" });
  } catch (err) {
    next(err);
  }
}

// ── Google OAuth ──────────────────────────────────────────────────────────────

const STATE_COOKIE_OPTIONS = (maxAgeMs: number) => ({
  httpOnly: true,
  secure: env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/api/v1/oauth", // readable by both /oauth/google and /oauth/google/callback
  maxAge: maxAgeMs,
});
const ROLE_COOKIE_OPTIONS = (maxAgeMs: number) => ({
  ...STATE_COOKIE_OPTIONS(maxAgeMs),
  httpOnly: true,
});

const buildErrorUrl = (message: string) =>
  `${env.FRONTEND_URL}/oauth/callback?status=error&message=${encodeURIComponent(message)}`;
const successUrl = (role: string) => `${env.FRONTEND_URL}/oauth/callback?status=success&role=${encodeURIComponent(role)}`;

/** GET /auth/google — kick off the flow: state cookie + redirect to consent. */
export async function startGoogle(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!oauthService.isGoogleConfigured()) {
      return res.redirect(buildErrorUrl("Google sign-in is not configured."));
    }
    const { state, url } = oauthService.buildAuthUrl();
    res.cookie(oauthService.STATE_COOKIE, state, STATE_COOKIE_OPTIONS(oauthService.STATE_MAX_AGE_MS));
    const role = req.query.role === "TEACHER" || req.query.role === "STUDENT" ? req.query.role : "STUDENT";
    res.cookie(oauthService.ROLE_COOKIE, role, ROLE_COOKIE_OPTIONS(oauthService.STATE_MAX_AGE_MS));
    return res.redirect(url);
  } catch (err) {
    next(err);
  }
}

/**
 * GET /auth/google/callback — the service does the whole flow and throws;
 * the controller only translates the outcome into redirects. OAuth failures
 * must redirect the browser to the frontend error page, not return JSON.
 */
export async function handleGoogleCallback(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = await oauthService.completeGoogleLogin({
      code: String(req.query.code ?? ""),
      state: String(req.query.state ?? ""),
      storedState: req.cookies?.[oauthService.STATE_COOKIE],
      requestedRole: req.cookies?.[oauthService.ROLE_COOKIE] === "TEACHER" ? "TEACHER" : "STUDENT",
      req,
      res,
    });

    res.cookie(oauthService.STATE_COOKIE, "", STATE_COOKIE_OPTIONS(1));
    res.cookie(oauthService.ROLE_COOKIE, "", ROLE_COOKIE_OPTIONS(1));
    return res.redirect(successUrl(user.role));
  } catch (error) {
    logger.error({ err: error }, "Google OAuth failed");
    return res.redirect(buildErrorUrl("Google sign-in failed. Please try again."));
  }
}

