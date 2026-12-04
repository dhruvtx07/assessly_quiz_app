import { Request, Response, NextFunction } from "express";
import * as aiService from "../services/ai/ai.service.js";
import { ok } from "../core/response.js";

export async function generateQuestions(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await aiService.generateQuestions({
      userId: req.user!.id,
      requestId: req.requestId,
      ...req.body,
    });
    return ok(req, res, { data: result });
  } catch (err) {
    next(err);
  }
}

export async function enhanceQuestion(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await aiService.enhanceQuestion({
      userId: req.user!.id,
      requestId: req.requestId,
      ...req.body,
    });
    return ok(req, res, { data: result });
  } catch (err) {
    next(err);
  }
}

export async function resourceQA(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await aiService.answerFromResource({
      userId: req.user!.id,
      requestId: req.requestId,
      ...req.body,
    });
    return ok(req, res, { data: result });
  } catch (err) {
    next(err);
  }
}

export async function insights(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await aiService.getInsights({
      userId: req.user!.id,
      requestId: req.requestId,
      role: req.user!.role as "STUDENT" | "TEACHER",
      ...req.body,
    });
    return ok(req, res, { data: result });
  } catch (err) {
    next(err);
  }
}

export async function chat(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await aiService.chatQuizFinder({
      userId: req.user!.id,
      requestId: req.requestId,
      ...req.body,
    });
    return ok(req, res, { data: result });
  } catch (err) {
    next(err);
  }
}
