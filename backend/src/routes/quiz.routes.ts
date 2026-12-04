import { Router } from "express";
import { z } from "zod";
import * as quizController from "../controllers/quiz.controller.js";
import { authenticate, requireRole } from "../middleware/auth.js";
import { validate, validateQuery } from "../middleware/validate.js";

const router = Router();

const createQuizSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(200, "Title must be at most 200 characters"),
  description: z.string().max(10000, "Description must be at most 10,000 characters").optional().nullable(),
  category: z.string().max(120, "Category must be at most 120 characters").optional().nullable(),
  timerType: z.enum(["NONE", "PER_QUIZ", "PER_QUESTION"]).default("NONE"),
  timerSeconds: z.number().int().positive().optional().nullable(),
  isPublished: z.boolean().default(false),
  quizMode: z.enum(["NORMAL", "LIVE", "BOTH"]).default("BOTH"),
  revealAnswers: z.enum(["DURING_ATTEMPT", "AFTER_SUBMIT", "NEVER"]).default("AFTER_SUBMIT"),
  maxAttempts: z.number().int().min(1, "maxAttempts must be at least 1").optional().nullable().default(null),
  scheduledAt: z.string().datetime().optional().nullable(),
  closesAt: z.string().datetime().optional().nullable(),
  resultsReleaseAt: z.string().datetime().optional().nullable(),
  negativeMarking: z.boolean().default(false),
  antiCheat: z.boolean().default(false),
});

const updateQuizSchema = createQuizSchema.partial();

const inviteSchema = z.object({
  emails: z.array(z.string().email()).min(1, "At least one email is required").max(50),
  expiresAt: z.string().datetime().optional().nullable(),
});

const listQuizzesQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
  search: z.string().max(200).optional(),
  category: z.string().max(120).optional(),
  status: z.enum(["published", "draft"]).optional(),
  quizMode: z.enum(["NORMAL", "LIVE", "BOTH"]).optional(),
  sort: z.enum(["newest", "oldest", "title"]).optional(),
});

router.get("/", authenticate, validateQuery(listQuizzesQuerySchema), quizController.list);
router.post("/", authenticate, requireRole("TEACHER"), validate(createQuizSchema), quizController.create);
router.get("/:id", authenticate, quizController.getById);
router.get("/:id/results/export", authenticate, requireRole("TEACHER"), quizController.exportResults);
router.post("/:id/invites", authenticate, requireRole("TEACHER"), validate(inviteSchema), quizController.sendInvites);
router.get("/:id/invites", authenticate, requireRole("TEACHER"), quizController.listInvites);
router.put("/:id", authenticate, requireRole("TEACHER"), validate(updateQuizSchema), quizController.update);
router.delete("/:id", authenticate, requireRole("TEACHER"), quizController.remove);

export default router;
