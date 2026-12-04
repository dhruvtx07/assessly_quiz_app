import prisma from "../config/db.js";
import env from "../config/env.js";
import { AppError } from "../middleware/errorHandler.js";
import { getActiveSubscription } from "./subscription.service.js";

/**
 * Usage metering — compact port of the auth service's usage.service core:
 *  - windows per (user, feature, period), mode from USAGE_PERIOD_MODE:
 *      • anchored (default): the anchor is created on first use and the window
 *        rolls after the period duration (24h / calendar month / never)
 *      • calendar: windows are the local calendar day/month in USAGE_TIMEZONE
 *  - aggregate counters per (user, feature, period, periodStart) — a new window
 *    simply creates a new counter row, no reset cron
 *  - append-only usage_logs ledger, idempotent on (userId, requestKey)
 *  - limits come from the active subscription's plan (null = unlimited)
 *  - USAGE_DIRECT_CONSUME_ENABLED=false turns synchronous consumption off
 *
 * Not ported (documented delta): the reversals API and admin throttle knobs.
 */

export type Period = "DAILY" | "MONTHLY" | "LIFETIME";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Local calendar window start in USAGE_TIMEZONE (calendar mode). */
function calendarPeriodStart(period: Period, now: Date): string {
  if (period === "LIFETIME") return "lifetime";
  const month = new Intl.DateTimeFormat("en-CA", {
    timeZone: env.USAGE_TIMEZONE,
    year: "numeric",
    month: "2-digit",
  }).format(now); // YYYY-MM
  if (period === "MONTHLY") return `${month}-01`;
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone: env.USAGE_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now); // YYYY-MM-DD
  return day;
}

/** UTC calendar-month add with end-of-month clamping. */
function addUtcMonths(date: Date, months: number): Date {
  const result = new Date(date.getTime());
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const daysInMonth = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, daysInMonth));
  return result;
}

/**
 * Anchored window (auth-service usage_windows parity): the anchor is created
 * on first use and the window rolls once the period duration has elapsed.
 * Returns the window's current periodStart (counter identity).
 */
async function anchoredPeriodStart(userId: string, feature: string, period: Period, now: Date): Promise<string> {
  const window = await prisma.usageWindow.upsert({
    where: { userId_feature_period: { userId, feature, period } },
    create: { userId, feature, period, periodStart: now.toISOString() },
    update: {},
  });

  const anchor = new Date(window.periodStart);
  const durationMs =
    period === "DAILY" ? DAY_MS : period === "MONTHLY" ? addUtcMonths(anchor, 1).getTime() - anchor.getTime() : Number.POSITIVE_INFINITY;

  if (Number.isFinite(durationMs) && now.getTime() - anchor.getTime() >= durationMs) {
    const newStart = now.toISOString();
    await prisma.usageWindow.update({ where: { id: window.id }, data: { periodStart: newStart } });
    return newStart;
  }
  return window.periodStart;
}

async function resolvePeriodStart(userId: string, feature: string, period: Period, now: Date): Promise<string> {
  if (env.USAGE_PERIOD_MODE === "anchored") {
    return anchoredPeriodStart(userId, feature, period, now);
  }
  return calendarPeriodStart(period, now);
}

export interface ConsumeInput {
  userId: string;
  feature: string;
  quantity?: number;
  requestKey: string;
  metadata?: Record<string, unknown>;
}

/**
 * Record usage against the active plan's limits and return the resulting
 * counters. Throws 429 LIMIT_REACHED when a finite limit is hit.
 */
export async function consumeUsage({ userId, feature, quantity = 1, requestKey, metadata }: ConsumeInput) {
  if (!env.USAGE_DIRECT_CONSUME_ENABLED) {
    return { skipped: true as const };
  }

  // Idempotency guard: the same requestKey never double-counts.
  const existing = await prisma.usageLog.findUnique({ where: { requestKey } });
  if (existing) {
    return { idempotent: true as const, status: existing.status };
  }

  const subscription = await getActiveSubscription(userId);
  const limits = subscription?.plan.limits ?? [];

  const now = new Date();
  const results: Array<{ period: Period; used: number; limitValue: number | null }> = [];
  const periodStarts: Partial<Record<Period, string>> = {};

  for (const period of ["DAILY", "MONTHLY", "LIFETIME"] as const) {
    const limit = limits.find((row) => row.feature === feature && row.period === period);
    const limitValue = limit ? limit.limitValue : null;
    const periodStart = await resolvePeriodStart(userId, feature, period, now);
    periodStarts[period] = periodStart;

    const counter = await prisma.usageCounter.upsert({
      where: { userId_feature_period_periodStart: { userId, feature, period, periodStart } },
      create: { userId, feature, period, periodStart, used: quantity },
      update: { used: { increment: quantity } },
    });

    if (limitValue !== null && counter.used > limitValue) {
      // Roll this period's increment back — the limit is authoritative.
      await prisma.usageCounter
        .update({ where: { id: counter.id }, data: { used: { decrement: quantity } } })
        .catch(() => undefined);
      throw new AppError(
        `Usage limit reached for ${feature} (${period.toLowerCase()}). Upgrade your plan to continue.`,
        429,
        "LIMIT_REACHED",
        { feature, period, used: counter.used - quantity, requested: quantity, limitValue },
      );
    }

    results.push({ period, used: counter.used, limitValue });
  }

  await prisma.usageLog.create({
    data: {
      userId,
      subscriptionId: subscription?.id ?? null,
      feature,
      quantity,
      requestKey,
      status: "CONSUMED",
      dailyPeriodStart: periodStarts.DAILY ?? null,
      monthlyPeriodStart: periodStarts.MONTHLY ?? null,
      lifetimePeriodStart: periodStarts.LIFETIME ?? null,
      metadata: (metadata ?? null) as never,
    },
  });

  return { idempotent: false as const, results };
}

/** Current counters vs plan limits for a user (dashboard/admin view). */
export async function getUsageSummary(userId: string) {
  const subscription = await getActiveSubscription(userId);
  const limits = subscription?.plan.limits ?? [];
  const counters = await prisma.usageCounter.findMany({ where: { userId } });

  const features = Array.from(new Set([...limits.map((l) => l.feature), ...counters.map((c) => c.feature)]));

  // Latest counter per (feature, period) — works in both window modes without
  // mutating window anchors.
  const latest = (feature: string, period: Period) =>
    counters
      .filter((c) => c.feature === feature && c.period === period)
      .sort((a, b) => (a.periodStart < b.periodStart ? 1 : -1))[0];

  return {
    plan: subscription ? { code: subscription.plan.code, name: subscription.plan.name } : null,
    periodMode: env.USAGE_PERIOD_MODE,
    features: features.map((feature) => ({
      feature,
      daily: { used: latest(feature, "DAILY")?.used ?? 0, limit: limits.find((l) => l.feature === feature && l.period === "DAILY")?.limitValue ?? null },
      monthly: { used: latest(feature, "MONTHLY")?.used ?? 0, limit: limits.find((l) => l.feature === feature && l.period === "MONTHLY")?.limitValue ?? null },
      lifetime: { used: latest(feature, "LIFETIME")?.used ?? 0, limit: limits.find((l) => l.feature === feature && l.period === "LIFETIME")?.limitValue ?? null },
    })),
  };
}
