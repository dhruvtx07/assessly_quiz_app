import { Router, Request, Response, NextFunction } from "express";
import { authenticate } from "../middleware/auth.js";
import env from "../config/env.js";
import { ok } from "../core/response.js";
import { badRequest, unauthorized } from "../core/api-error.js";
import * as planService from "../services/plan.service.js";
import * as subscriptionService from "../services/subscription.service.js";
import * as usageService from "../services/usage.service.js";
import * as paymentService from "../services/payment.service.js";

const router = Router();

/** GET /api/plans — public plan catalogue. */
router.get("/plans", async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const plans = await planService.getPlans();
    return ok(_req, res, { data: plans });
  } catch (err) {
    next(err);
  }
});

/** GET /api/subscription — current active subscription for the logged-in user. */
router.get("/subscription", authenticate, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const subscription = await subscriptionService.getActiveSubscription(req.user!.id);
    return ok(req, res, { data: subscription });
  } catch (err) {
    next(err);
  }
});

/** GET /api/usage — counters vs plan limits for the logged-in user. */
router.get("/usage", authenticate, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const summary = await usageService.getUsageSummary(req.user!.id);
    return ok(req, res, { data: summary });
  } catch (err) {
    next(err);
  }
});

/** POST /api/billing/checkout — create a PENDING order for a plan (manual provider). */
router.post("/billing/checkout", authenticate, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const planCode = String(req.body?.planCode ?? "");
    if (!planCode) throw badRequest("planCode is required");
    const order = await paymentService.createCheckoutOrder({
      userId: req.user!.id,
      planCode,
      checkoutKey: req.body?.checkoutKey ? String(req.body.checkoutKey) : undefined,
    });
    return ok(req, res, { data: order, message: "Order created" });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/billing/webhook — provider payment events (replay-safe).
 * Manual provider: authenticates via x-webhook-secret === PAYMENT_WEBHOOK_SECRET.
 */
router.post("/billing/webhook", async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const secret = req.headers["x-webhook-secret"];
    if (!secret || secret !== env.PAYMENT_WEBHOOK_SECRET) {
      throw unauthorized("Invalid webhook secret");
    }
    const body = req.body ?? {};
    if (!body.providerEventId || !body.providerOrderId || !body.eventType) {
      throw badRequest("providerEventId, providerOrderId and eventType are required");
    }
    const result = await paymentService.handlePaymentEvent({
      providerEventId: String(body.providerEventId),
      eventType: String(body.eventType),
      providerOrderId: String(body.providerOrderId),
      providerPaymentId: body.providerPaymentId ? String(body.providerPaymentId) : undefined,
      status: body.status === "PAID" ? "PAID" : body.status === "REFUNDED" ? "REFUNDED" : body.status === "CANCELLED" ? "CANCELLED" : "FAILED",
      payload: body.payload,
    });
    return ok(req, res, { data: result });
  } catch (err) {
    next(err);
  }
});

/** GET /api/billing/orders — purchase history for the logged-in user. */
router.get("/billing/orders", authenticate, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const orders = await paymentService.getOrdersForUser(req.user!.id);
    return ok(req, res, { data: orders });
  } catch (err) {
    next(err);
  }
});

export default router;
