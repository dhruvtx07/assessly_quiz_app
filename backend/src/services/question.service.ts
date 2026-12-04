import { Prisma, QuestionType } from "@prisma/client";
import prisma from "../config/db.js";
import { AppError } from "../middleware/errorHandler.js";
import { assertQuizEditable } from "./quiz.service.js";

export interface QuestionOption {
  text: string;
  isCorrect: boolean;
  imageUrl?: string | null;
}

export interface QuestionData {
  id?: string;
  type?: QuestionType;
  section?: string | null;
  text?: string;
  imageUrl?: string | null;
  options?: QuestionOption[] | null;
  correctAnswer?: string | null;
  points?: number;
  negativePoints?: number;
}

interface ValidatableQuestion {
  type: QuestionType;
  text: string;
  options: QuestionOption[] | null;
  correctAnswer: string | null;
  points: number;
}

/**
 * Type-aware validation shared by the single-question and bulk-save paths.
 * The route schema validates shape; this validates meaning, so the API cannot
 * be bypassed by calling it directly (the UI applies the same rules).
 */
export function assertValidQuestion(question: ValidatableQuestion): void {
  if (!question.text || !question.text.trim()) {
    throw new AppError("Question text is required", 400);
  }
  if (!Number.isInteger(question.points) || question.points < 1) {
    throw new AppError("Question points must be at least 1", 400);
  }

  if (question.type === "FILL_BLANK" || question.type === "SHORT_ANSWER" || question.type === "NUMERIC") {
    if (!question.correctAnswer || !question.correctAnswer.trim()) {
      throw new AppError("This question type requires a correct answer", 400);
    }
    if (question.type === "NUMERIC" && Number.isNaN(Number(question.correctAnswer.trim()))) {
      throw new AppError("Numeric questions require a valid number", 400);
    }
    return;
  }

  const options = question.options ?? [];
  const minimum = 2;
  const maximum = question.type === "TRUE_FALSE" ? 2 : 10;
  if (options.length < minimum || options.length > maximum) {
    throw new AppError(
      `${question.type === "TRUE_FALSE" ? "True/False" : "Multiple choice"} questions require between ${minimum} and ${maximum} options`,
      400,
    );
  }
  if (options.some((option) => !option.text || !option.text.trim())) {
    throw new AppError("Every option needs text", 400);
  }
  const correctCount = options.filter((option) => option.isCorrect).length;
  if (question.type === "MULTI_SELECT") {
    if (correctCount < 1) {
      throw new AppError("At least one option must be marked correct", 400);
    }
  } else if (correctCount !== 1) {
    throw new AppError("Exactly one option must be marked correct", 400);
  }
}

function normalizeOptions(options: QuestionOption[] | null | undefined): QuestionOption[] | null {
  if (!options) return null;
  return options.map((option) => ({
    text: option.text.trim(),
    isCorrect: Boolean(option.isCorrect),
    ...(option.imageUrl ? { imageUrl: option.imageUrl } : {}),
  }));
}

function jsonOptions(options: QuestionOption[] | null) {
  return options === null ? Prisma.DbNull : (options as unknown as Prisma.InputJsonValue);
}

async function assertQuizOwnership(quizId: string, teacherId: string) {
  const quiz = await prisma.quiz.findUnique({ where: { id: quizId } });
  if (!quiz) throw new AppError("Quiz not found", 404);
  if (quiz.teacherId !== teacherId) throw new AppError("Not authorized", 403);
  return quiz;
}

export async function addQuestion(quizId: string, teacherId: string, data: QuestionData) {
  await assertQuizOwnership(quizId, teacherId);
  await assertQuizEditable(quizId);

  const maxOrder = await prisma.question.aggregate({
    where: { quizId },
    _max: { order: true },
  });

  const normalized: ValidatableQuestion = {
    type: data.type as QuestionType,
    text: data.text ?? "",
    options: normalizeOptions(data.options),
    correctAnswer: data.correctAnswer?.trim() || null,
    points: data.points ?? 1,
  };
  assertValidQuestion(normalized);

  return prisma.question.create({
    data: {
      type: normalized.type,
      section: data.section?.trim() || null,
      text: normalized.text.trim(),
      imageUrl: data.imageUrl ?? null,
      options: jsonOptions(normalized.options),
      correctAnswer: normalized.correctAnswer,
      points: normalized.points,
      negativePoints: data.negativePoints ?? 0,
      quizId,
      order: (maxOrder._max.order ?? -1) + 1,
    },
  });
}

export async function updateQuestion(id: string, teacherId: string, data: QuestionData) {
  const existing = await prisma.question.findUnique({
    where: { id },
    include: { quiz: { select: { id: true, teacherId: true } } },
  });
  if (!existing) throw new AppError("Question not found", 404);
  if (existing.quiz.teacherId !== teacherId) throw new AppError("Not authorized", 403);
  await assertQuizEditable(existing.quiz.id);

  // Merge with the stored record so partial updates are validated against the
  // final state (e.g. clearing the answer of a Fill-Blank question).
  const merged: ValidatableQuestion = {
    type: (data.type ?? existing.type) as QuestionType,
    text: data.text ?? existing.text,
    options:
      data.options !== undefined
        ? normalizeOptions(data.options)
        : ((existing.options as unknown as QuestionOption[] | null) ?? null),
    correctAnswer:
      data.correctAnswer !== undefined
        ? data.correctAnswer?.trim() || null
        : existing.correctAnswer,
    points: data.points ?? existing.points,
  };
  assertValidQuestion(merged);

  return prisma.question.update({
    where: { id },
    data: {
      ...(data.type !== undefined ? { type: data.type } : {}),
      ...(data.section !== undefined ? { section: data.section?.trim() || null } : {}),
      ...(data.text !== undefined ? { text: data.text.trim() } : {}),
      ...(data.imageUrl !== undefined ? { imageUrl: data.imageUrl } : {}),
      ...(data.correctAnswer !== undefined ? { correctAnswer: merged.correctAnswer } : {}),
      ...(data.points !== undefined ? { points: data.points } : {}),
      ...(data.negativePoints !== undefined ? { negativePoints: data.negativePoints } : {}),
      ...(data.options !== undefined ? { options: jsonOptions(merged.options) } : {}),
    },
  });
}

export async function deleteQuestion(id: string, teacherId: string) {
  const question = await prisma.question.findUnique({
    where: { id },
    include: { quiz: { select: { id: true, teacherId: true } }, _count: { select: { answers: true } } },
  });
  if (!question) throw new AppError("Question not found", 404);
  if (question.quiz.teacherId !== teacherId) throw new AppError("Not authorized", 403);
  await assertQuizEditable(question.quiz.id);
  if (question._count.answers > 0) {
    throw new AppError(
      "Cannot delete a question that has already been answered. Remove it from attempts first or duplicate the quiz.",
      400,
    );
  }

  return prisma.question.delete({ where: { id } });
}

export async function reorderQuestions(quizId: string, teacherId: string, questionIds: string[]) {
  await assertQuizOwnership(quizId, teacherId);
  await assertQuizEditable(quizId);

  const updates = questionIds.map((qId, index) =>
    prisma.question.update({ where: { id: qId }, data: { order: index } })
  );

  return prisma.$transaction(updates);
}

/**
 * Replace the full question list for a quiz in one transaction.
 * Questions with a known id are updated, new ones are created, and rows that
 * are no longer in the payload are deleted. Array position is the order.
 */
export async function saveQuestions(quizId: string, teacherId: string, questions: QuestionData[]) {
  await assertQuizOwnership(quizId, teacherId);
  await assertQuizEditable(quizId);

  const existing = await prisma.question.findMany({
    where: { quizId },
    select: { id: true, type: true, text: true, imageUrl: true, options: true, correctAnswer: true, points: true, order: true, _count: { select: { answers: true } } },
    orderBy: { order: "asc" },
  });
  const existingIds = new Set(existing.map((question) => question.id));

  const seen = new Set<string>();
  const prepared = questions.map((question, index) => {
    if (question.id) {
      if (!existingIds.has(question.id)) {
        throw new AppError(`Question ${question.id} does not belong to this quiz`, 400);
      }
      if (seen.has(question.id)) {
        throw new AppError("Duplicate question id in payload", 400);
      }
      seen.add(question.id);
    }

    const normalized: ValidatableQuestion = {
      type: question.type as QuestionType,
      text: question.text ?? "",
      options: normalizeOptions(question.options),
      correctAnswer: question.correctAnswer?.trim() || null,
      points: question.points ?? 1,
    };
    assertValidQuestion(normalized);

    return {
      id: question.id,
      order: index,
      data: {
        type: normalized.type,
        section: question.section?.trim() || null,
        text: normalized.text.trim(),
        imageUrl: question.imageUrl ?? null,
        options: jsonOptions(normalized.options),
        correctAnswer: normalized.correctAnswer,
        points: normalized.points,
        negativePoints: question.negativePoints ?? 0,
      },
    };
  });

  // Deleting a question that already has answers would destroy attempt
  // history (and fail on the FK); refuse with a clear message instead.
  const removed = existing.filter((question) => !seen.has(question.id));
  const blocked = removed.find((question) => question._count.answers > 0);
  if (blocked) {
    throw new AppError(
      "Cannot delete a question that has already been answered. Remove it from attempts first or duplicate the quiz.",
      400,
    );
  }

  return prisma.$transaction(async (tx) => {
    if (removed.length > 0) {
      await tx.question.deleteMany({ where: { id: { in: removed.map((question) => question.id) } } });
    }

    for (const question of prepared) {
      if (question.id) {
        await tx.question.update({ where: { id: question.id }, data: { ...question.data, order: question.order } });
      } else {
        await tx.question.create({ data: { ...question.data, quizId, order: question.order } });
      }
    }

    return tx.question.findMany({ where: { quizId }, orderBy: { order: "asc" } });
  });
}
