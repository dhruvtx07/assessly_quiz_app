import { Request, Response, NextFunction } from "express";
import * as attemptService from "../services/attempt.service.js";
import { ok, created } from "../core/response.js";

export async function start(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await attemptService.startAttempt(req.params.quizId as string, req.user!.id);
    return created(req, res, { data: result });
  } catch (err) {
    next(err);
  }
}

export async function submit(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await attemptService.submitAttempt(
      req.params.id as string,
      req.user!.id,
      req.body.answers,
      Number(req.body.pausedMs ?? 0),
    );
    return ok(req, res, { data: result });
  } catch (err) {
    next(err);
  }
}

export async function getById(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const attempt = await attemptService.getAttempt(req.params.id as string, req.user!.id);
    return ok(req, res, { data: attempt });
  } catch (err) {
    next(err);
  }
}

export async function history(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const attempts = await attemptService.getStudentHistory(
      req.user!.id,
      req.validatedQuery?.quizId as string | undefined,
      Number(req.validatedQuery?.page ?? 1),
      Number(req.validatedQuery?.limit ?? 20)
    );
    return ok(req, res, { data: attempts });
  } catch (err) {
    next(err);
  }
}

export async function logProctorEvent(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await attemptService.recordProctorEvent(
      req.params.id as string,
      req.user!.id,
      req.body.type,
      req.body.detail,
    );
    return ok(req, res, { data: result });
  } catch (err) {
    next(err);
  }
}
