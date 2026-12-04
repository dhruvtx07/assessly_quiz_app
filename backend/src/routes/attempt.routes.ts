import { Router } from "express";
import { z } from "zod";
import * as attemptController from "../controllers/attempt.controller.js";
import { authenticate, requireRole } from "../middleware/auth.js";
import { validate, validateQuery } from "../middleware/validate.js";

const router = Router();

const submitSchema = z.object({
  answers: z.array(
    z.object({
      questionId: z.string().uuid(),
      selectedOption: z.union([z.number().int(), z.array(z.number().int())]).optional().nullable(),
      textAnswer: z.string().max(5000, "Answer must be at most 5,000 characters").optional().nullable(),
      // Photo answers are disabled; unknown keys are stripped by Zod so older
      // clients that still send imageUrl cannot attach one.
      timeTaken: z.number().int().min(0).optional(),
    })
  ),
  // Milliseconds the client spent paused (e.g. while showing answer feedback).
  pausedMs: z.number().int().min(0).optional(),
});

const proctorEventSchema = z.object({
  type: z.enum(["TAB_SWITCH", "FULLSCREEN_EXIT", "COPY_PASTE", "WINDOW_BLUR"]),
  detail: z.string().max(300).optional(),
});

const historyQuerySchema = z.object({
  quizId: z.string().uuid().optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

router.post("/quizzes/:quizId/start", authenticate, requireRole("STUDENT"), attemptController.start);
router.post("/attempts/:id/submit", authenticate, requireRole("STUDENT"), validate(submitSchema), attemptController.submit);
router.post("/attempts/:id/proctor-event", authenticate, requireRole("STUDENT"), validate(proctorEventSchema), attemptController.logProctorEvent);
router.get("/attempts/:id", authenticate, attemptController.getById);
router.get("/me/attempts", authenticate, validateQuery(historyQuerySchema), attemptController.history);

export default router;
