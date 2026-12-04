import { Router } from "express";
import * as authController from "../controllers/auth.controller.js";
import { authGeneralRateLimiter } from "../middleware/rateLimit.js";

/**
 * Google OAuth — auth-service (root repo) parity:
 *   GET /api/v1/oauth/google           → start the consent flow
 *   GET /api/v1/oauth/google/callback  → Google redirects here; session cookies
 *                                        are issued, then the browser is sent
 *                                        to FRONTEND_URL/oauth/callback
 *
 * The state cookie is scoped to /api/v1/oauth so it is readable by both routes.
 */
const router = Router();

router.get("/google", authGeneralRateLimiter, authController.startGoogle);
router.get("/google/callback", authController.handleGoogleCallback);

export default router;
