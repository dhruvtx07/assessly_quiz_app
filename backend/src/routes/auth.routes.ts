import { Router } from "express";
import { z } from "zod";
import * as authController from "../controllers/auth.controller.js";
import { authenticate } from "../middleware/auth.js";
import { authRateLimiter, authGeneralRateLimiter, sessionRateLimiter } from "../middleware/rateLimit.js";
import { validate } from "../middleware/validate.js";
const router = Router();

const passwordSchema = z
  .string()
  .min(10, "Password must be at least 10 characters")
  .max(128, "Password must be at most 128 characters")
  .regex(/[A-Z]/, "Password must include at least one uppercase letter")
  .regex(/[a-z]/, "Password must include at least one lowercase letter")
  .regex(/[0-9]/, "Password must include at least one number")
  .regex(/[^A-Za-z0-9]/, "Password must include at least one special character");

const emailSchema = z.string().trim().toLowerCase().email("Invalid email");

const registerSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  name: z.string().trim().min(1, "Name is required").max(100, "Name must be at most 100 characters"),
  role: z.enum(["STUDENT", "TEACHER"], { message: "Role must be STUDENT or TEACHER" }),
});

const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Password is required"),
});

const verifyEmailSchema = z.object({
  token: z.string().min(1, "Token is required"),
});

const resendVerificationSchema = z.object({
  email: emailSchema,
});

const forgotPasswordSchema = z.object({
  email: emailSchema,
});

const resetPasswordSchema = z.object({
  token: z.string().min(1, "Token is required"),
  password: passwordSchema,
});

// Strict tier (login / resend / forgot / reset) — auth-service strictAuthLimiter parity
router.post("/login", authRateLimiter, validate(loginSchema), authController.login);
router.post("/resend-verification", authRateLimiter, validate(resendVerificationSchema), authController.resendVerification);
router.post("/forgot-password", authRateLimiter, validate(forgotPasswordSchema), authController.forgotPassword);
router.post("/reset-password", authRateLimiter, validate(resetPasswordSchema), authController.resetPassword);

// General tier (register / verify / logout / me / oauth) — authLimiter parity
router.post("/register", authGeneralRateLimiter, validate(registerSchema), authController.register);
router.post("/verify-email", authGeneralRateLimiter, validate(verifyEmailSchema), authController.verifyEmail);
router.post("/refresh", sessionRateLimiter, authController.refresh);
router.post("/logout", authGeneralRateLimiter, authController.logout);
router.get("/me", sessionRateLimiter, authenticate, authController.getMe);

export default router;

