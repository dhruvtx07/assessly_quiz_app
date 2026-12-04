import { Request, Response, NextFunction } from "express";
import * as questionService from "../services/question.service.js";
import { ok, created } from "../core/response.js";

export async function add(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const question = await questionService.addQuestion(req.params.quizId as string, req.user!.id, req.body);
    return created(req, res, { data: question });
  } catch (err) {
    next(err);
  }
}

export async function saveAll(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const questions = await questionService.saveQuestions(
      req.params.quizId as string,
      req.user!.id,
      req.body.questions,
    );
    return ok(req, res, { data: questions, message: "Questions saved" });
  } catch (err) {
    next(err);
  }
}

export async function update(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const question = await questionService.updateQuestion(req.params.id as string, req.user!.id, req.body);
    return ok(req, res, { data: question });
  } catch (err) {
    next(err);
  }
}

export async function remove(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await questionService.deleteQuestion(req.params.id as string, req.user!.id);
    return ok(req, res, { message: "Question deleted" });
  } catch (err) {
    next(err);
  }
}

export async function reorder(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await questionService.reorderQuestions(req.params.quizId as string, req.user!.id, req.body.questionIds);
    return ok(req, res, { message: "Questions reordered" });
  } catch (err) {
    next(err);
  }
}
