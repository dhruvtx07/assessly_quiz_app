import { Router } from "express";
import { z } from "zod";
import * as shareController from "../controllers/share.controller.js";
import { authenticate } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";

const router = Router();

const createShareSchema = z.object({
  kind: z.enum(["quiz", "live", "scorecard"]),
  id: z.string().min(1, "id is required"),
});

// Any authenticated user may mint a link, but the service checks ownership:
// teachers for quizzes/live sessions, students (or the teacher) for scorecards.
router.post("/", authenticate, validate(createShareSchema), shareController.create);

// Public — the signed token is the capability.
router.get("/:token", shareController.resolve);

export default router;
