import { Router } from "express";
import * as leaderboardController from "../controllers/leaderboard.controller.js";
import { authenticate, requireRole } from "../middleware/auth.js";

const router = Router();

/** GET /api/v1/teacher/overview — dashboard totals across all owned quizzes. */
router.get("/overview", authenticate, requireRole("TEACHER"), leaderboardController.overview);

export default router;
