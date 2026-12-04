import { Request, Response, NextFunction } from "express";
import * as quizService from "../services/quiz.service.js";
import * as attemptService from "../services/attempt.service.js";
import { ok, created } from "../core/response.js";

export async function create(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const quiz = await quizService.createQuiz(req.user!.id, req.body);
    return created(req, res, { data: quiz });
  } catch (err) {
    next(err);
  }
}

export async function list(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const isTeacher = req.user?.role === "TEACHER";
    const page = Number(req.validatedQuery?.page ?? 1);
    const limit = Number(req.validatedQuery?.limit ?? (isTeacher ? 20 : 12));
    const search = req.validatedQuery?.search as string | undefined;
    const category = req.validatedQuery?.category as string | undefined;
    const sort = req.validatedQuery?.sort as "newest" | "oldest" | "title" | undefined;
    const status = req.validatedQuery?.status as "published" | "draft" | undefined;
    const quizMode = req.validatedQuery?.quizMode as "NORMAL" | "LIVE" | "BOTH" | undefined;

    const quizzes = await quizService.getQuizzes(
      isTeacher
        ? {
            teacherId: req.user!.id,
            search,
            category,
            sort,
            quizMode,
            ...(status ? { published: status === "published" } : {}),
          }
        : { published: true, search, category, sort, quizMode: quizMode ?? "NORMAL", studentId: req.user?.id },
      { page, limit }
    );
    return ok(req, res, { data: quizzes });
  } catch (err) {
    next(err);
  }
}

export async function getById(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const isTeacher = req.user?.role === "TEACHER";
    const quiz = await quizService.getQuizById(req.params.id as string, isTeacher, req.user?.id);
    return ok(req, res, { data: quiz });
  } catch (err) {
    next(err);
  }
}

export async function update(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const quiz = await quizService.updateQuiz(req.params.id as string, req.user!.id, req.body);
    return ok(req, res, { data: quiz });
  } catch (err) {
    next(err);
  }
}

export async function remove(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await quizService.deleteQuiz(req.params.id as string, req.user!.id);
    return ok(req, res, { message: "Quiz deleted" });
  } catch (err) {
    next(err);
  }
}

/** Download all completed attempts for a quiz as a CSV file (teacher only). */
export async function exportResults(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const quizId = req.params.id as string;
    const quiz = await quizService.getQuizById(quizId, req.user!.role === "TEACHER");
    const attempts = await attemptService.getAttemptsForQuiz(quizId, 500);

    const header = [
      "AttemptId",
      "StudentName",
      "StudentEmail",
      "QuizTitle",
      "Score",
      "TotalPoints",
      "Percentage",
      "TimeTakenSeconds",
      "CompletedAt",
    ];

    const escapeCsv = (value: unknown): string => {
      const str = value == null ? "" : String(value);
      if (/[",\r\n]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
      return str;
    };

    const lines = attempts.map((attempt) =>
      [
        attempt.id,
        attempt.student?.name ?? "",
        attempt.student?.email ?? "",
        attempt.quiz?.title ?? "",
        attempt.score,
        attempt.totalPoints,
        (attempt.percentage ?? 0).toFixed(2),
        attempt.timeTaken,
        attempt.completedAt ? new Date(attempt.completedAt).toISOString() : "",
      ]
        .map(escapeCsv)
        .join(","),
    );

    const csv = [header.join(","), ...lines].join("\n");

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${(quiz.title || "quiz").replace(/[^a-z0-9]+/gi, "_")}_results.csv"`,
    );
    res.status(200).send(csv);
  } catch (err) {
    next(err);
  }
}

export async function sendInvites(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { emails, expiresAt } = req.body as { emails: string[]; expiresAt?: string | null };
    const invites = await quizService.sendQuizInvites(req.params.id as string, req.user!.id, emails, expiresAt);
    return ok(req, res, { data: invites });
  } catch (err) {
    next(err);
  }
}

export async function listInvites(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const invites = await quizService.listQuizInvites(req.params.id as string, req.user!.id);
    return ok(req, res, { data: invites });
  } catch (err) {
    next(err);
  }
}
