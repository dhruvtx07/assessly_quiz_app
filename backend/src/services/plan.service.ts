import prisma from "../config/db.js";
import { AppError } from "../core/api-error.js";

/**
 * Plans — port of the auth service's plan.service (FREE baseline).
 * The default plan is resolved by the isDefault flag, never a hardcoded id.
 */

export const DEFAULT_PLAN = {
  code: "FREE",
  name: "Free",
  description: "Core quiz features with fair-use mail throttling.",
  price: 0,
  currency: "INR",
  billingInterval: "NONE" as const,
  isDefault: true,
  sortOrder: 0,
  // feature quotas (null = unlimited, 0 = blocked)
  limits: [
    { feature: "quizzes.create", period: "DAILY" as const, limitValue: null },
    { feature: "quizzes.create", period: "MONTHLY" as const, limitValue: null },
    { feature: "attempts.start", period: "DAILY" as const, limitValue: null },
    { feature: "attempts.start", period: "MONTHLY" as const, limitValue: null },
    // AI usage is metered by the AI service using these exact feature keys.
    // null keeps the default plan unlimited until an administrator assigns
    // numeric quotas in PlanLimit (for example, 50 daily / 500 monthly).
    { feature: "ai_generation", period: "DAILY" as const, limitValue: 5 },
    { feature: "ai_generation", period: "MONTHLY" as const, limitValue: 30 },
    { feature: "ai_insights", period: "DAILY" as const, limitValue: 1 },
    { feature: "ai_insights", period: "MONTHLY" as const, limitValue: 30 },
    { feature: "ai_chat", period: "DAILY" as const, limitValue: 0 },
    { feature: "ai_chat", period: "MONTHLY" as const, limitValue: 0 },
  ],
  // finite-retry mail throttle baseline (auth-service 004 seeder values)
  throttleSettings: [
    { feature: "verify_email", enabled: true, maxAttempts: 3, windowSeconds: 15 * 60, baseDelaySeconds: 60, multiplier: 2, maxDelaySeconds: 240 },
    { feature: "resend_verification", enabled: true, maxAttempts: 3, windowSeconds: 15 * 60, baseDelaySeconds: 60, multiplier: 2, maxDelaySeconds: 240 },
    { feature: "password_reset", enabled: true, maxAttempts: 3, windowSeconds: 15 * 60, baseDelaySeconds: 60, multiplier: 2, maxDelaySeconds: 240 },
  ],
};

/** Idempotent — safe to run on every seed. Upserts plan + limits + throttle settings. */
export async function seedDefaultPlans() {
  const plan = await prisma.plan.upsert({
    where: { code: DEFAULT_PLAN.code },
    update: {
      name: DEFAULT_PLAN.name,
      description: DEFAULT_PLAN.description,
      isDefault: DEFAULT_PLAN.isDefault,
      status: "ACTIVE",
    },
    create: {
      code: DEFAULT_PLAN.code,
      name: DEFAULT_PLAN.name,
      description: DEFAULT_PLAN.description,
      price: DEFAULT_PLAN.price,
      currency: DEFAULT_PLAN.currency,
      billingInterval: DEFAULT_PLAN.billingInterval,
      isDefault: DEFAULT_PLAN.isDefault,
      sortOrder: DEFAULT_PLAN.sortOrder,
      status: "ACTIVE",
    },
  });

  for (const limit of DEFAULT_PLAN.limits) {
    await prisma.planLimit.upsert({
      where: { planId_feature_period: { planId: plan.id, feature: limit.feature, period: limit.period } },
      update: { limitValue: limit.limitValue },
      create: { planId: plan.id, feature: limit.feature, period: limit.period, limitValue: limit.limitValue },
    });
  }

  for (const setting of DEFAULT_PLAN.throttleSettings) {
    await prisma.planThrottleSetting.upsert({
      where: { planId_feature: { planId: plan.id, feature: setting.feature } },
      update: { ...setting },
      create: { planId: plan.id, ...setting },
    });
  }

  return plan;
}

export async function getPlans() {
  return prisma.plan.findMany({
    where: { status: "ACTIVE" },
    orderBy: { sortOrder: "asc" },
    include: { limits: true },
  });
}

// De-duplicates concurrent self-heal attempts (e.g. parallel signups on a
// fresh database) so the seed upserts never race each other.
let defaultPlanProvisioning: Promise<unknown> | null = null;

/**
 * The default plan is resolved by the isDefault flag, never a hardcoded id.
 * If it is missing (fresh DB / seed not run) it is provisioned on demand —
 * registration must never 500 just because the seeder was skipped.
 */
export async function getDefaultPlan() {
  const find = () => prisma.plan.findFirst({ where: { isDefault: true, status: "ACTIVE" } });

  const existing = await find();
  if (existing) return existing;

  defaultPlanProvisioning ??= seedDefaultPlans().finally(() => {
    defaultPlanProvisioning = null;
  });
  await defaultPlanProvisioning.catch(() => undefined);

  const plan = await find();
  if (!plan) {
    throw new AppError(
      "Default plan could not be provisioned — check the database connection and run `npm run db:seed`.",
      503,
      "DEFAULT_PLAN_MISSING",
    );
  }
  return plan;
}

export async function getPlanByCode(code: string) {
  return prisma.plan.findFirst({ where: { code, status: "ACTIVE" } });
}
