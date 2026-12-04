import { randomUUID } from "crypto";
import prisma from "../config/db.js";
import { badRequest, notFound } from "../core/api-error.js";
import { activatePaidSubscription } from "./subscription.service.js";
import { getPlanByCode } from "./plan.service.js";

/**
 * Payments — compact port of the auth service's payment.service (manual
 * provider): a checkout creates a PENDING order; a verified provider webhook
 * (replay-safe via unique providerEventId) marks it PAID and activates the
 * subscription. Activation only ever happens from a recorded payment event.
 */

export interface CheckoutInput {
  userId: string;
  planCode: string;
  checkoutKey?: string;
}

export async function createCheckoutOrder({ userId, planCode, checkoutKey }: CheckoutInput) {
  const plan = await getPlanByCode(planCode);
  if (!plan) throw notFound(`Plan "${planCode}" is not available`);

  const key = checkoutKey ?? randomUUID();
  const existing = checkoutKey
    ? await prisma.paymentOrder.findUnique({ where: { checkoutKey: key } })
    : null;
  if (existing) {
    if (existing.userId !== userId) throw badRequest("Checkout key already in use");
    return existing;
  }

  return prisma.paymentOrder.create({
    data: {
      userId,
      planId: plan.id,
      planCode: plan.code,
      amount: plan.price,
      currency: plan.currency,
      status: "PENDING",
      provider: "manual",
      checkoutKey: key,
    },
    include: { plan: true },
  });
}

export interface PaymentEventInput {
  providerEventId: string;
  eventType: string;
  providerOrderId: string;
  providerPaymentId?: string;
  status: "PAID" | "FAILED" | "CANCELLED" | "REFUNDED";
  payload?: Record<string, unknown>;
}

/**
 * Replay-safe webhook handling: unique providerEventId prevents double
 * processing; only a recorded event can move an order to PAID.
 */
export async function handlePaymentEvent(input: PaymentEventInput) {
  const order = await prisma.paymentOrder.findUnique({ where: { providerOrderId: input.providerOrderId } });
  if (!order) throw notFound("Unknown order");

  const replay = await prisma.paymentEvent.findUnique({ where: { providerEventId: input.providerEventId } });
  if (replay) {
    return { replay: true as const, orderId: order.id, status: order.status };
  }

  await prisma.paymentEvent.create({
    data: {
      paymentOrderId: order.id,
      providerEventId: input.providerEventId,
      eventType: input.eventType,
      payload: (input.payload ?? null) as never,
      processedAt: new Date(),
    },
  });

  if (input.status === "PAID") {
    if (order.status === "PAID") {
      return { replay: false as const, orderId: order.id, status: order.status };
    }
    await prisma.$transaction(async (tx) => {
      await tx.paymentOrder.update({
        where: { id: order.id },
        data: {
          status: "PAID",
          paidAt: new Date(),
          providerPaymentId: input.providerPaymentId ?? order.providerPaymentId,
        },
      });
    });
    if (order.userId) {
      const subscription = await activatePaidSubscription(order.userId, order.planId, order.id);
      return { replay: false as const, orderId: order.id, status: "PAID" as const, subscriptionId: subscription.id };
    }
  }

  await prisma.paymentOrder.update({ where: { id: order.id }, data: { status: input.status } });
  return { replay: false as const, orderId: order.id, status: input.status };
}

export async function getOrdersForUser(userId: string) {
  return prisma.paymentOrder.findMany({ where: { userId }, orderBy: { createdAt: "desc" } });
}
