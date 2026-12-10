import prisma from "../config/db.js";
import { AppError } from "../middleware/errorHandler.js";

/**
 * Finite-retry mail throttle — full DB-backed port of the auth service's
 * throttle.service (throttle_settings + throttle_states via Prisma).
 *
 * Semantics kept identical:
 *  - fixed window per (feature, subject=email) with a max-attempts cap
 *  - cooldown ladder between sends: base × multiplier^(n-1), capped
 *  - reserve happens for EVERY submitted address (even ones with no account),
 *    so a 429 can never be used to enumerate registered emails
 *  - a failed send releases its slot (no phantom cooldown)
 *  - 429 EMAIL_THROTTLE_EXCEEDED with retryAfterSeconds in details
 *  - plan settings come from PlanThrottleSetting; missing/disabled → passthrough
 *
 * NOTE: unlike the source (SELECT ... FOR UPDATE inside a transaction), this
 * uses a short upsert+update sequence — exact concurrency parity would need
 * raw row locks; fine for the current single-instance deployment.
 */

export const MAIL_THROTTLE_ACTIONS = {
  VERIFY_EMAIL: "verify_email",
  RESEND_VERIFICATION: "resend_verification",
  PASSWORD_RESET: "password_reset",
} as const;

export type MailThrottleAction = (typeof MAIL_THROTTLE_ACTIONS)[keyof typeof MAIL_THROTTLE_ACTIONS];

const ACTION_LABELS: Record<string, string> = {
  [MAIL_THROTTLE_ACTIONS.VERIFY_EMAIL]: "verification",
  [MAIL_THROTTLE_ACTIONS.RESEND_VERIFICATION]: "verification",
  [MAIL_THROTTLE_ACTIONS.PASSWORD_RESET]: "password reset",
};

/** Wait required after the n-th send: base × multiplier^(n-1), capped. */
const cooldownForAttempt = (
  setting: { baseDelaySeconds: number; multiplier: number; maxDelaySeconds: number },
  attempts: number,
): number => {
  if (attempts < 1 || setting.baseDelaySeconds <= 0) return 0;
  const raw = setting.baseDelaySeconds * setting.multiplier ** (attempts - 1);
  const capped = setting.maxDelaySeconds > 0 ? Math.min(raw, setting.maxDelaySeconds) : raw;
  return Math.max(1, Math.ceil(capped));
};

const throttleExceeded = (message: string, details: Record<string, unknown>) =>
  new AppError(message, 429, "EMAIL_THROTTLE_EXCEEDED", details);

export interface ThrottleInfo {
  retryAfterSeconds: number;
  attempts: number;
  maxAttempts: number;
}

/**
 * Reserve a slot, run the sender, release the slot if the sender throws,
 * and return both the sender result and the next cooldown metadata.
 */
export async function withThrottleMeta<T>(
  { feature, subject }: { feature: string; subject: string },
  send: () => Promise<T>,
): Promise<{ result: T; throttle: ThrottleInfo }> {
  const normalizedSubject = subject.trim().toLowerCase();
  const now = new Date();
  const label = ACTION_LABELS[feature] ?? feature;

  const plan = await prisma.plan.findFirst({ where: { isDefault: true, status: "ACTIVE" } });
  if (!plan) {
    // Throttle config not seeded yet — never block auth flows on that.
    return { result: await send(), throttle: { retryAfterSeconds: 0, attempts: 0, maxAttempts: 0 } };
  }
  const setting = await prisma.planThrottleSetting.findUnique({
    where: { planId_feature: { planId: plan.id, feature } },
  });
  if (!setting || !setting.enabled) {
    return { result: await send(), throttle: { retryAfterSeconds: 0, attempts: 0, maxAttempts: 0 } };
  }

  const windowMs = setting.windowSeconds * 1000;

  const state = await prisma.throttleState.upsert({
    where: { feature_subject: { feature, subject: normalizedSubject } },
    create: { feature, subject: normalizedSubject, attempts: 0, windowStartedAt: now },
    update: {},
  });

  let attempts = state.attempts;
  let windowStartedAt = state.windowStartedAt;
  let lastAttemptAt = state.lastAttemptAt;

  // A new fixed window resets both the cap and the cooldown ladder.
  if (now.getTime() - windowStartedAt.getTime() >= windowMs) {
    attempts = 0;
    windowStartedAt = now;
    lastAttemptAt = null;
  }

  // Hard cap first — the multiplier cannot grant an earlier retry once the
  // attempts are exhausted; only the window reset governs.
  if (attempts >= setting.maxAttempts) {
    const retryAfter = Math.max(1, Math.ceil((windowStartedAt.getTime() + windowMs - now.getTime()) / 1000));
    throw throttleExceeded(`Too many ${label} emails. Try again in ${retryAfter} seconds.`, {
      feature,
      reason: "attempts_exhausted",
      attempts,
      maxAttempts: setting.maxAttempts,
      windowSeconds: setting.windowSeconds,
      retryAfterSeconds: retryAfter,
      resetsAt: new Date(windowStartedAt.getTime() + windowMs).toISOString(),
    });
  }

  const cooldownSeconds = cooldownForAttempt(setting, attempts);
  if (lastAttemptAt && cooldownSeconds > 0) {
    const nextAllowedAt = lastAttemptAt.getTime() + cooldownSeconds * 1000;
    if (now.getTime() < nextAllowedAt) {
      const retryAfter = Math.max(1, Math.ceil((nextAllowedAt - now.getTime()) / 1000));
      throw throttleExceeded(`Please wait ${retryAfter} seconds before requesting another ${label} email.`, {
        feature,
        reason: "cooldown",
        cooldownSeconds,
        retryAfterSeconds: retryAfter,
        resetsAt: new Date(nextAllowedAt).toISOString(),
      });
    }
  }

  const previousLastAttemptAt = lastAttemptAt;
  attempts += 1;

  await prisma.throttleState.update({
    where: { id: state.id },
    data: { attempts, windowStartedAt, lastAttemptAt: now },
  });

  try {
    const result = await send();
    const retryAfterSeconds =
      attempts >= setting.maxAttempts
        ? Math.max(1, Math.ceil((windowStartedAt.getTime() + windowMs - now.getTime()) / 1000))
        : cooldownForAttempt(setting, attempts);
    return {
      result,
      throttle: { retryAfterSeconds, attempts, maxAttempts: setting.maxAttempts },
    };
  } catch (error) {
    // Release the reserved slot — best effort. lastAttemptAt is restored so a
    // failed send does not start a cooldown the user did not actually trigger.
    await prisma.throttleState
      .update({
        where: { id: state.id },
        data: { attempts: Math.max(0, attempts - 1), lastAttemptAt: previousLastAttemptAt },
      })
      .catch(() => undefined);
    throw error;
  }
}

/**
 * Reserve a slot, run the sender, and release the slot if the sender throws.
 */
export async function withThrottle<T>(
  params: { feature: string; subject: string },
  send: () => Promise<T>,
): Promise<T> {
  const { result } = await withThrottleMeta(params, send);
  return result;
}
