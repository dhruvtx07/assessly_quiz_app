import { Prisma, AnswerReveal } from "@prisma/client";
import prisma from "../config/db.js";
import { AppError } from "../middleware/errorHandler.js";

interface AnswerInput {
  questionId: string;
  selectedOption?: number | number[] | null;
  textAnswer?: string | null;
  imageUrl?: string | null;
  timeTaken?: number;
}

interface QuestionOption {
  text: string;
  isCorrect: boolean;
  imageUrl?: string | null;
}

type AttemptWithSelections<T> = T & {
  answers?: Array<{
    selectedOption?: number | null;
    textAnswer?: string | null;
    question?: { type?: string };
  }>;
};

/** Restore the complete multi-select selection for API consumers. */
function restoreMultiSelectSelections<T>(attempt: AttemptWithSelections<T>): T {
  if (!attempt.answers) return attempt as T;
  return {
    ...attempt,
    answers: attempt.answers.map((answer) => {
      if (answer.question?.type !== "MULTI_SELECT" || typeof answer.textAnswer !== "string") return answer;
      try {
        const parsed: unknown = JSON.parse(answer.textAnswer);
        if (Array.isArray(parsed) && parsed.every((value) => Number.isInteger(value))) {
          return { ...answer, selectedOption: parsed as number[] };
        }
      } catch {
        // Keep the relational first-option value for legacy/non-JSON answers.
      }
      return answer;
    }),
  } as T;
}

interface StudentQuestion {
  id: string;
  type: string;
  section?: string | null;
  text: string;
  imageUrl: string | null;
  options: Array<{ text: string; imageUrl?: string | null; isCorrect?: boolean }> | null;
  correctAnswer?: string | null;
  order: number;
  points: number;
  negativePoints?: number;
}

function studentQuestion(
  question: {
    id: string;
    type: string;
    section?: string | null;
    text: string;
    imageUrl: string | null;
    options: Prisma.JsonValue | null;
    correctAnswer: string | null;
    order: number;
    points: number;
    negativePoints?: number;
  },
  reveal: AnswerReveal,
): StudentQuestion {
  const includeCorrect = reveal === "DURING_ATTEMPT";
  const options = (question.options as unknown as QuestionOption[] | null) ?? null;
  return {
    id: question.id,
    type: question.type,
    section: question.section ?? null,
    text: question.text,
    imageUrl: question.imageUrl,
    options: options
      ? options.map((option) =>
          includeCorrect
            ? { text: option.text, isCorrect: option.isCorrect, ...(option.imageUrl ? { imageUrl: option.imageUrl } : {}) }
            : { text: option.text, ...(option.imageUrl ? { imageUrl: option.imageUrl } : {}) },
        )
      : null,
    // Only send the answer key when the quiz explicitly reveals it during the
    // attempt. For AFTER_SUBMIT / NEVER the property is omitted entirely.
    ...(includeCorrect ? { correctAnswer: question.correctAnswer } : {}),
    order: question.order,
    points: question.points,
    negativePoints: question.negativePoints ?? 0,
  };
}

/**
 * Shape an attempt response for its viewer.
 *
 * - Teachers always receive the full attempt so they can review/grade.
 * - Scheduled results hide the score *and* the answer key until release.
 * - Quizzes configured as NEVER omit the entire `answers` collection, not just
 *   the correctness flags, so the answer key never leaves the server.
 * - AFTER_SUBMIT / DURING_ATTEMPT keep full answers once submitted. During the
 *   attempt, `studentQuestion()` controls what is sent.
 */
export function sanitizeAttemptForStudent<
  T extends {
    score?: number;
    percentage?: number;
    quiz: { revealAnswers: AnswerReveal; teacherId?: string; resultsReleaseAt?: Date | null };
    answers?: Array<{
      isCorrect: boolean;
      points?: number;
      question: { options: Prisma.JsonValue | null; correctAnswer: string | null };
    }>;
  },
>(attempt: T, userId: string): T | (Omit<T, "answers"> & { resultsPending?: boolean }) {
  if (attempt.quiz.teacherId === userId) return attempt; // teacher always sees answers

  const resultsPending = Boolean(
    attempt.quiz.resultsReleaseAt && new Date() < new Date(attempt.quiz.resultsReleaseAt),
  );

  if (!resultsPending && attempt.quiz.revealAnswers !== "NEVER") return attempt;

  // Drop the whole answers collection rather than sending empty/null answer
  // fields. Without per-question records there is nothing to infer the key from.
  const { answers: _answers, ...withoutAnswers } = attempt;
  void _answers;

  return {
    ...withoutAnswers,
    ...(resultsPending ? { score: 0, percentage: 0, resultsPending: true } : {}),
  };
}

/** Per-quiz timer is a hard deadline; per-question allows the sum of all slots. */
function computeExpiry(quiz: {
  timerType: string;
  timerSeconds: number | null;
  questions: Array<unknown>;
}): Date | null {
  if (!quiz.timerSeconds || quiz.timerSeconds <= 0) return null;
  if (quiz.timerType === "PER_QUIZ") {
    return new Date(Date.now() + quiz.timerSeconds * 1000);
  }
  if (quiz.timerType === "PER_QUESTION") {
    // A student can never legitimately spend more than one slot per question.
    return new Date(Date.now() + quiz.timerSeconds * Math.max(quiz.questions.length, 1) * 1000);
  }
  return null;
}

export async function startAttempt(quizId: string, studentId: string) {
  const quiz = await prisma.quiz.findUnique({
    where: { id: quizId },
    include: {
      questions: {
        orderBy: { order: "asc" },
        select: {
          id: true,
          type: true,
          section: true,
          text: true,
          imageUrl: true,
          options: true,
          correctAnswer: true,
          order: true,
          points: true,
          negativePoints: true,
        },
      },
    },
  });

  if (!quiz) throw new AppError("Quiz not found", 404);
  if (!quiz.isPublished) throw new AppError("Quiz is not published", 400);

  const now = new Date();
  if (quiz.scheduledAt && now < quiz.scheduledAt) {
    throw new AppError(`Quiz is scheduled for ${quiz.scheduledAt.toISOString()} and has not started yet`, 400);
  }
  if (quiz.closesAt && now > quiz.closesAt) {
    throw new AppError("Quiz has closed and is no longer accepting attempts", 400);
  }

  // Refreshing the quiz page must resume the latest unfinished attempt rather
  // than creating a second attempt. Completed attempts are still governed by
  // the configured maximum.
  const unfinishedAttempt = await prisma.attempt.findFirst({
    where: { quizId, studentId, completedAt: null },
    orderBy: { startedAt: "desc" },
  });

  // Teacher-configured attempt limit. Once the student has completed
  // `maxAttempts` attempts for this quiz, no new attempt may start.
  if (!unfinishedAttempt && quiz.maxAttempts != null) {
    const attemptCount = await prisma.attempt.count({
      where: { quizId, studentId, completedAt: { not: null } },
    });
    if (attemptCount >= quiz.maxAttempts) {
      throw new AppError("Maximum attempts reached for this quiz", 400);
    }
  }

  const attempt = unfinishedAttempt ?? await prisma.attempt.create({
    data: {
      quizId,
      studentId,
      totalPoints: quiz.questions.reduce((sum, q) => sum + q.points, 0),
      expiresAt: computeExpiry(quiz),
    },
  });

  return {
    attempt: { id: attempt.id, startedAt: attempt.startedAt, expiresAt: attempt.expiresAt },
    quiz: {
      id: quiz.id,
      title: quiz.title,
      timerType: quiz.timerType,
      timerSeconds: quiz.timerSeconds,
      revealAnswers: quiz.revealAnswers,
      antiCheat: quiz.antiCheat,
      negativeMarking: quiz.negativeMarking,
      resultsReleaseAt: quiz.resultsReleaseAt,
    },
    // A student never receives the answer key unless the teacher explicitly
    // chose to reveal it during the attempt.
    questions: quiz.questions.map((question) => studentQuestion(question, quiz.revealAnswers)),
  };
}

export async function submitAttempt(
  attemptId: string,
  studentId: string,
  answers: AnswerInput[],
  pausedMs = 0,
) {
  const attempt = await prisma.attempt.findUnique({
    where: { id: attemptId },
    include: { quiz: { include: { questions: true } } },
  });

  if (!attempt) throw new AppError("Attempt not found", 404);
  if (attempt.studentId !== studentId) throw new AppError("Not authorized", 403);
  if (attempt.completedAt) throw new AppError("Attempt already submitted", 400);

  const questionMap = new Map(attempt.quiz.questions.map((q) => [q.id, q]));

  // Last answer wins if a question is sent twice; unknown questions are
  // rejected. Questions that are missing from the payload are stored as
  // unattempted so results and analytics can distinguish them from wrong.
  const provided = new Map<string, AnswerInput>();
  for (const answer of answers) {
    if (!questionMap.has(answer.questionId)) {
      throw new AppError(`Question ${answer.questionId} not found`, 400);
    }
    provided.set(answer.questionId, answer);
  }

  let score = 0;
  const answerRecords = attempt.quiz.questions.map((question) => {
    const answer = provided.get(question.id);
    const hasSelected =
      answer?.selectedOption != null &&
      (!Array.isArray(answer.selectedOption) || answer.selectedOption.length > 0);
    const isAnswered =
      !!answer &&
      (hasSelected ||
        (typeof answer.textAnswer === "string" && answer.textAnswer.trim().length > 0) ||
        (typeof answer.imageUrl === "string" && answer.imageUrl.trim().length > 0));

    let isCorrect = false;
    if (isAnswered && answer) {
      const options = question.options as unknown as QuestionOption[] | null;
      if (question.type === "MCQ" || question.type === "TRUE_FALSE") {
        if (options && typeof answer.selectedOption === "number") {
          const correctIndex = options.findIndex((option) => option.isCorrect);
          isCorrect = answer.selectedOption === correctIndex;
        }
      } else if (question.type === "MULTI_SELECT") {
        if (options && Array.isArray(answer.selectedOption)) {
          const correctIndices = options
            .map((opt, idx) => (opt.isCorrect ? idx : -1))
            .filter((idx) => idx >= 0);
          const chosen = [...new Set(answer.selectedOption)].sort((a, b) => a - b);
          isCorrect =
            chosen.length === correctIndices.length &&
            chosen.every((val, idx) => val === correctIndices[idx]);
        }
      } else if (question.type === "FILL_BLANK" || question.type === "SHORT_ANSWER") {
        isCorrect =
          !!question.correctAnswer &&
          (answer.textAnswer ?? "").trim().toLowerCase() === question.correctAnswer.trim().toLowerCase();
      } else if (question.type === "NUMERIC") {
        const expected = Number(question.correctAnswer);
        const actual = Number((answer.textAnswer ?? "").trim());
        isCorrect =
          !!question.correctAnswer &&
          !Number.isNaN(expected) &&
          !Number.isNaN(actual) &&
          Math.abs(actual - expected) <= 1e-6;
      }
    }

    let points = 0;
    if (isCorrect) {
      points = question.points;
    } else if (isAnswered && attempt.quiz.negativeMarking && question.negativePoints > 0) {
      points = -question.negativePoints;
    }
    score += points;

    const selectedOption = Array.isArray(answer?.selectedOption)
      ? answer.selectedOption[0] ?? null
      : answer?.selectedOption ?? null;
    const textAnswer =
      question.type === "MULTI_SELECT" && Array.isArray(answer?.selectedOption)
        ? JSON.stringify(answer.selectedOption)
        : answer?.textAnswer ?? null;

    return {
      attemptId,
      questionId: question.id,
      selectedOption,
      textAnswer,
      imageUrl: answer?.imageUrl ?? null,
      timeTaken: Math.max(0, Math.floor(answer?.timeTaken ?? 0)),
      isAnswered,
      isCorrect,
      points,
    };
  });

  const now = Date.now();
  const deadline = attempt.expiresAt?.getTime();
  const effectiveNow = deadline ? Math.min(now, deadline) : now;
  const safePausedMs = Math.max(0, Math.min(pausedMs, effectiveNow - attempt.startedAt.getTime()));
  const timeTaken = Math.max(0, Math.floor((effectiveNow - attempt.startedAt.getTime() - safePausedMs) / 1000));
  const percentage = attempt.totalPoints > 0 ? Math.max(0, (score / attempt.totalPoints) * 100) : 0;

  const [, updatedAttempt] = await prisma.$transaction([
    prisma.answer.createMany({ data: answerRecords }),
    prisma.attempt.update({
      where: { id: attemptId },
      data: { score, percentage, timeTaken, completedAt: new Date() },
      include: {
        quiz: { select: { id: true, title: true, teacherId: true, revealAnswers: true, resultsReleaseAt: true } },
        answers: { include: { question: true }, orderBy: { question: { order: "asc" } } },
      },
    }),
  ]);

  return sanitizeAttemptForStudent(restoreMultiSelectSelections(updatedAttempt), studentId);
}

export async function getAttempt(attemptId: string, userId: string) {
  const attempt = await prisma.attempt.findUnique({
    where: { id: attemptId },
    include: {
      quiz: { select: { id: true, title: true, teacherId: true, revealAnswers: true, resultsReleaseAt: true } },
      answers: {
        include: {
          question: {
            select: { id: true, type: true, section: true, text: true, imageUrl: true, options: true, correctAnswer: true, points: true, negativePoints: true },
          },
        },
        orderBy: { question: { order: "asc" } },
      },
      student: { select: { id: true, name: true } },
    },
  });

  if (!attempt) throw new AppError("Attempt not found", 404);
  if (attempt.studentId !== userId && attempt.quiz.teacherId !== userId) {
    throw new AppError("Not authorized", 403);
  }

  return sanitizeAttemptForStudent(restoreMultiSelectSelections(attempt), userId);
}

export async function getStudentHistory(studentId: string, quizId?: string, page = 1, limit = 20) {
  const where: { studentId: string; quizId?: string; completedAt: { not: null } } = {
    studentId,
    completedAt: { not: null },
  };
  if (quizId) where.quizId = quizId;

  const safeLimit = Math.min(Math.max(limit, 1), 100);
  const safePage = Math.max(page, 1);
  const skip = (safePage - 1) * safeLimit;

  return prisma.attempt.findMany({
    where,
    take: safeLimit,
    skip,
    include: {
      quiz: { select: { id: true, title: true, category: true } },
    },
    orderBy: { completedAt: "desc" },
  });
}

export async function recordProctorEvent(
  attemptId: string,
  studentId: string,
  type: "TAB_SWITCH" | "FULLSCREEN_EXIT" | "COPY_PASTE" | "WINDOW_BLUR",
  detail?: string,
) {
  const attempt = await prisma.attempt.findUnique({
    where: { id: attemptId },
    select: { id: true, studentId: true, completedAt: true, tabSwitchCount: true, fullscreenExits: true, proctorFlags: true },
  });
  if (!attempt) throw new AppError("Attempt not found", 404);
  if (attempt.studentId !== studentId) throw new AppError("Not authorized", 403);
  if (attempt.completedAt) return { recorded: false };

  const existingFlags = Array.isArray(attempt.proctorFlags)
    ? (attempt.proctorFlags as Array<{ type: string; detail?: string; at: string }>)
    : [];
  const nextFlags = [...existingFlags.slice(-49), { type, ...(detail ? { detail } : {}), at: new Date().toISOString() }];

  const isTabSwitch = type === "TAB_SWITCH" || type === "WINDOW_BLUR";
  const isFullscreenExit = type === "FULLSCREEN_EXIT";

  // Use database-side increments so two events arriving together cannot
  // overwrite each other's counters (the old read-then-write form could make
  // the teacher see fewer warnings, including zero tab switches).
  const updatedAttempt = await prisma.attempt.update({
    where: { id: attemptId },
    data: {
      ...(isTabSwitch ? { tabSwitchCount: { increment: 1 } } : {}),
      ...(isFullscreenExit ? { fullscreenExits: { increment: 1 } } : {}),
      proctorFlags: nextFlags,
    },
    select: { tabSwitchCount: true, fullscreenExits: true },
  });

  return {
    recorded: true,
    tabSwitchCount: updatedAttempt.tabSwitchCount,
    fullscreenExits: updatedAttempt.fullscreenExits,
  };
}

/** Teacher-facing: all completed attempts for one quiz, newest first. */
export async function getAttemptsForQuiz(quizId: string, limit = 200) {
  const safeLimit = Math.min(Math.max(limit, 1), 200);
  return prisma.attempt.findMany({
    where: { quizId, completedAt: { not: null } },
    include: {
      quiz: { select: { id: true, title: true } },
      student: { select: { id: true, name: true, email: true } },
    },
    orderBy: { completedAt: "desc" },
    take: safeLimit,
  });
}
