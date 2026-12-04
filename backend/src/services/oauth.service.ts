import bcrypt from "bcrypt";
import { randomBytes } from "crypto";
import type { Request, Response } from "express";
import prisma from "../config/db.js";
import env from "../config/env.js";
import { AppError } from "../middleware/errorHandler.js";
import { issueSession } from "./auth.service.js";
import { UserStatus, AuthProvider, Role } from "@prisma/client";

const SALT_ROUNDS = 12;

const PROVIDER = "google";
const SCOPE = "openid email profile";
export const STATE_COOKIE = "oauth_state";
export const ROLE_COOKIE = "oauth_role";
export const STATE_MAX_AGE_MS = 10 * 60 * 1000;

const randomToken = () => randomBytes(32).toString("hex");

export const isGoogleConfigured = () => Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);

const redirectUri = () =>
  env.GOOGLE_REDIRECT_URI || `http://localhost:${env.PORT}/api/v1/oauth/google/callback`;

export const buildAuthUrl = () => {
  const state = randomToken();
  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: SCOPE,
    state,
    prompt: "select_account",
  });
  return { state, url: `https://accounts.google.com/o/oauth2/v2/auth?${params}` };
};

const exchangeCodeForTokens = async (code: string) => {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: redirectUri(),
      grant_type: "authorization_code",
    }),
  });
  if (!response.ok) throw new Error(`Google token exchange failed: ${await response.text()}`);
  return (await response.json()) as { access_token: string };
};

const fetchProfile = async (accessToken: string) => {
  const response = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) throw new Error(`Google profile fetch failed: ${await response.text()}`);
  return (await response.json()) as {
    sub: string;
    email?: string;
    name?: string;
    picture?: string;
    email_verified?: boolean;
  };
};

interface GoogleProfile {
  providerUserId: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  emailVerifiedByGoogle: boolean;
}

const buildGoogleProfile = (payload: {
  sub: string;
  email?: string;
  name?: string;
  picture?: string;
  email_verified?: boolean;
}): GoogleProfile => ({
  providerUserId: String(payload.sub),
  email: String(payload.email ?? "").toLowerCase(),
  name: payload.name ?? (payload.email ? payload.email.split("@")[0] : "Google User"),
  avatarUrl: payload.picture ?? null,
  emailVerifiedByGoogle: Boolean(payload.email_verified),
});

const createGoogleUser = async (profile: GoogleProfile, requestedRole: Role = Role.STUDENT) => {
  // Google users have no local password — seed an unusable random hash.
  const unusablePassword = await bcrypt.hash(randomToken(), SALT_ROUNDS);
  return prisma.user.create({
    data: {
      email: profile.email,
      name: profile.name,
      password: unusablePassword,
      role: requestedRole,
      avatarUrl: profile.avatarUrl,
      authProvider: AuthProvider.GOOGLE,
      // Google verified the email — born usable, unlike email signups (PENDING).
      emailVerified: true,
      status: UserStatus.ACTIVE,
      oauthAccounts: {
        create: { provider: PROVIDER, providerUserId: profile.providerUserId },
      },
    },
  });
};

const linkGoogleToUser = async (
  user: { id: string; emailVerified: boolean; avatarUrl: string | null; name: string; status: UserStatus },
  profile: GoogleProfile,
) => {
  await prisma.oAuthAccount.create({
    data: { userId: user.id, provider: PROVIDER, providerUserId: profile.providerUserId },
  });
  if (!user.emailVerified) {
    await prisma.user.update({
      where: { id: user.id },
      data: {
        emailVerified: true,
        // Only a pending account is released to active — an admin-disabled
        // account stays disabled even after proving email ownership.
        ...(user.status === UserStatus.PENDING ? { status: UserStatus.ACTIVE } : {}),
      },
    });
  }
  if (!user.avatarUrl || !user.name) {
    await prisma.user.update({
      where: { id: user.id },
      data: { name: user.name || profile.name, avatarUrl: user.avatarUrl || profile.avatarUrl },
    });
  }
  return prisma.user.findUnique({ where: { id: user.id } });
};

const findOrCreateGoogleUser = async (profile: GoogleProfile, requestedRole: Role = Role.STUDENT) => {
  const linked = await prisma.oAuthAccount.findUnique({
    where: { provider_providerUserId: { provider: PROVIDER, providerUserId: profile.providerUserId } },
  });
  if (linked) return prisma.user.findUnique({ where: { id: linked.userId } });

  const existing = await prisma.user.findUnique({ where: { email: profile.email } });
  return existing ? linkGoogleToUser(existing, profile) : createGoogleUser(profile, requestedRole);
};

export const loginWithGoogle = async (code: string, requestedRole: Role = Role.STUDENT) => {
  const tokens = await exchangeCodeForTokens(code);
  const payload = await fetchProfile(tokens.access_token);
  const profile = buildGoogleProfile(payload);

  if (!profile.email) {
    throw new AppError("Google account did not return an email address", 403, "OAUTH_NO_EMAIL");
  }
  const user = await findOrCreateGoogleUser(profile, requestedRole);
  if (!user) throw new Error("Failed to resolve Google user");
  return user;
};

/**
 * Full OAuth callback flow: validate the anti-CSRF state, exchange the code,
 * find/create the user, issue the session cookies. Throws on any failure —
 * the controller translates that into a redirect to the frontend error page.
 */
export const completeGoogleLogin = async ({
  code,
  state,
  storedState,
  requestedRole,
  req,
  res,
}: {
  code: string;
  state: string;
  storedState: string | undefined;
  requestedRole?: Role;
  req: Request;
  res: Response;
}) => {
  if (!storedState || storedState !== state) {
    throw new AppError("Sign-in session expired. Please try again.", 403, "OAUTH_STATE_MISMATCH");
  }

  const user = await loginWithGoogle(code, requestedRole ?? Role.STUDENT);
  await issueSession(res, user.id, user.email, user.emailVerified, {
    userAgent: req.headers["user-agent"],
    ip: req.ip,
  });
  return user;
};
