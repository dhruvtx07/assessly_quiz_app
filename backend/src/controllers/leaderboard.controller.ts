import { Request, Response, NextFunction } from "express";
import * as leaderboardService from "../services/leaderboard.service.js";
import { ok } from "../core/response.js";

export async function analytics(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await leaderboardService.getQuizAnalytics(req.params.quizId as string, req.user!.id);
    return ok(req, res, { data });
  } catch (err) {
    next(err);
  }
}

export async function leaderboard(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await leaderboardService.getLeaderboard(req.params.quizId as string);
    return ok(req, res, { data });
  } catch (err) {
    next(err);
  }
}

export async function students(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await leaderboardService.getQuizStudents(req.params.quizId as string, req.user!.id);
    return ok(req, res, { data });
  } catch (err) {
    next(err);
  }
}

export async function overview(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await leaderboardService.getTeacherOverview(req.user!.id);
    return ok(req, res, { data });
  } catch (err) {
    next(err);
  }
}
