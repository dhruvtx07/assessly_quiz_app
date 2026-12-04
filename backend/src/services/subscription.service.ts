import prisma from "../config/db.js";
import { getDefaultPlan } from "./plan.service.js";

/**
 * Subscriptions — port of the auth service's subscription.service core:
 * every account is born on the default (Free) plan; legacy/unprovisioned
 * accounts get backfilled on first login; paid activation supersedes.
 */

/** Assign the default (Free) plan. Called at signup so no half-registered account exists without a plan. */
export async function assignDefaultFreePlan(userId: string, source: "SIGNUP" | "MIGRATION" | "ADMIN" = "SIGNUP") {
  const plan = await getDefaultPlan();
  return prisma.userSubscription.create({
    data: {
      userId,
      planId: plan.id,
      planCode: plan.code,
      status: "ACTIVE",
      startsAt: new Date(),
      source,
    },
    include: { plan: true },
  });
}

/** Active subscription = ACTIVE and the [startsAt, endsAt) window contains now. */
export async function getActiveSubscription(userId: string) {
  const now = new Date();
  return prisma.userSubscription.findFirst({
    where: {
      userId,
      status: "ACTIVE",
      startsAt: { lte: now },
      OR: [{ endsAt: null }, { endsAt: { gt: now } }],
    },
    orderBy: { startsAt: "desc" },
    include: { plan: { include: { limits: true, throttleSettings: true } } },
  });
}

/** Backfill for accounts created before provisioning existed (auth-service parity). */
export async function ensureActiveSubscription(userId: string) {
  const subscription = await getActiveSubscription(userId);
  if (subscription) return subscription;
  return assignDefaultFreePlan(userId, "MIGRATION");
}

/** Activate a paid plan: supersede current active rows, then create the new one. */
export async function activatePaidSubscription(userId: string, planId: string, paymentOrderId?: string) {
  return prisma.$transaction(async (tx) => {
    await tx.userSubscription.updateMany({
      where: { userId, status: "ACTIVE" },
      data: { status: "SUPERSEDED" },
    });
    const plan = await tx.plan.findUnique({ where: { id: planId } });
    if (!plan) throw new Error(`Plan ${planId} not found`);
    return tx.userSubscription.create({
      data: {
        userId,
        planId: plan.id,
        planCode: plan.code,
        status: "ACTIVE",
        startsAt: new Date(),
        source: "PAYMENT",
        paymentOrderId,
      },
      include: { plan: { include: { limits: true } } },
    });
  });
}
