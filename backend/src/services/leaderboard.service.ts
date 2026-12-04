import prisma from "../config/db.js";
import { AppError } from "../middleware/errorHandler.js";

/**
 * Older attempts may have the event log populated even when a counter was
 * lost by the previous read-then-write update. Deriving a floor from the log
 * keeps teacher analytics accurate for those attempts as well.
 */
function proctorCounts(attempt: {
  tabSwitchCount: number;
  fullscreenExits: number;
  proctorFlags: unknown;
}) {
  const flags = Array.isArray(attempt.proctorFlags)
    ? (attempt.proctorFlags as Array<{ type?: unknown }>)
    : [];
  return {
    tabSwitchCount: Math.max(
      attempt.tabSwitchCount ?? 0,
      flags.filter((flag) => flag.type === "TAB_SWITCH" || flag.type === "WINDOW_BLUR").length,
    ),
    fullscreenExits: Math.max(
      attempt.fullscreenExits ?? 0,
      flags.filter((flag) => flag.type === "FULLSCREEN_EXIT").length,
    ),
  };
}

export async function getQuizAnalytics(quizId: string, teacherId: string) {
  const quiz = await prisma.quiz.findUnique({ where: { id: quizId } });
  if (!quiz) throw new AppError("Quiz not found", 404);
  if (quiz.teacherId !== teacherId) throw new AppError("Not authorized", 403);

  const attempts = await prisma.attempt.findMany({
    where: { quizId, completedAt: { not: null } },
    include: {
      student: { select: { id: true, name: true, email: true } },
      answers: true,
    },
    orderBy: { completedAt: "desc" },
  });

  const totalAttempts = attempts.length;
  if (totalAttempts === 0) {
    return {
      totalAttempts: 0,
      averageScore: 0,
      averagePercentage: 0,
      totalAnswers: 0,
      answered: 0,
      unanswered: 0,
      completionRate: 0,
      scoreDistribution: [],
      questionStats: [],
      recentAttempts: [],
    };
  }

  const averageScore = attempts.reduce((s, a) => s + a.score, 0) / totalAttempts;
  const averagePercentage = attempts.reduce((s, a) => s + a.percentage, 0) / totalAttempts;

  // Score distribution buckets: 0-20, 21-40, 41-60, 61-80, 81-100
  const buckets = [0, 0, 0, 0, 0];
  for (const a of attempts) {
    const idx = Math.min(Math.floor(a.percentage / 20), 4);
    buckets[idx]++;
  }
  const scoreDistribution = [
    { range: "0-20%", count: buckets[0] },
    { range: "21-40%", count: buckets[1] },
    { range: "41-60%", count: buckets[2] },
    { range: "61-80%", count: buckets[3] },
    { range: "81-100%", count: buckets[4] },
  ];

  const allAnswers = attempts.flatMap((attempt) => attempt.answers);
  const answered = allAnswers.filter((answer) => answer.isAnswered).length;
  const unanswered = allAnswers.length - answered;
  const totalAnswers = allAnswers.length;

  // Per-question accuracy (attempted answers only — skipped questions are not
  // "wrong", they are simply unattempted).
  const questions = await prisma.question.findMany({
    where: { quizId },
    orderBy: { order: "asc" },
  });

  const questionStats = questions.map((q) => {
    const answers = allAnswers.filter((answer) => answer.questionId === q.id);
    const attempted = answers.filter((answer) => answer.isAnswered);
    const correct = attempted.filter((answer) => answer.isCorrect).length;
    const avgTimeTaken =
      attempted.length > 0
        ? Math.round(attempted.reduce((sum, a) => sum + (a.timeTaken ?? 0), 0) / attempted.length)
        : 0;
    return {
      questionId: q.id,
      section: q.section ?? null,
      text: q.text,
      totalAnswers: answers.length,
      answered: attempted.length,
      unanswered: answers.length - attempted.length,
      correctAnswers: correct,
      accuracy: attempted.length > 0 ? (correct / attempted.length) * 100 : 0,
      avgTimeTaken,
    };
  });

  return {
    totalAttempts,
    averageScore: Math.round(averageScore * 100) / 100,
    averagePercentage: Math.round(averagePercentage * 100) / 100,
    totalAnswers,
    answered,
    unanswered,
    completionRate: totalAnswers > 0 ? Math.round((answered / totalAnswers) * 10000) / 100 : 0,
    scoreDistribution,
    questionStats,
    recentAttempts: attempts.slice(0, 20).map((a) => {
      const counts = proctorCounts(a);
      return {
        id: a.id,
        student: a.student,
        score: a.score,
        totalPoints: a.totalPoints,
        percentage: a.percentage,
        timeTaken: a.timeTaken,
        ...counts,
        proctorFlags: a.proctorFlags,
        completedAt: a.completedAt,
      };
    }),
  };
}

/** Per-student roll-up for a single quiz (teacher view). */
export async function getQuizStudents(quizId: string, teacherId: string) {
  const quiz = await prisma.quiz.findUnique({ where: { id: quizId } });
  if (!quiz) throw new AppError("Quiz not found", 404);
  if (quiz.teacherId !== teacherId) throw new AppError("Not authorized", 403);

  const attempts = await prisma.attempt.findMany({
    where: { quizId, completedAt: { not: null } },
    include: { student: { select: { id: true, name: true, email: true } } },
    orderBy: { percentage: "desc" },
  });

  const byStudent = new Map<string, {
    student: { id: string; name: string; email: string };
    attempts: number;
    bestPercentage: number;
    bestScore: number;
    totalPoints: number;
    averagePercentage: number;
    timeTaken: number;
    lastAttemptAt: Date | null;
  }>();

  for (const attempt of attempts) {
    const current = byStudent.get(attempt.studentId);
    if (!current) {
      byStudent.set(attempt.studentId, {
        student: attempt.student,
        attempts: 1,
        bestPercentage: attempt.percentage,
        bestScore: attempt.score,
        totalPoints: attempt.totalPoints,
        averagePercentage: attempt.percentage,
        timeTaken: attempt.timeTaken,
        lastAttemptAt: attempt.completedAt,
      });
      continue;
    }
    current.attempts += 1;
    current.averagePercentage += attempt.percentage;
    if (attempt.percentage > current.bestPercentage) {
      current.bestPercentage = attempt.percentage;
      current.bestScore = attempt.score;
      current.totalPoints = attempt.totalPoints;
      current.timeTaken = attempt.timeTaken;
    }
    if (attempt.completedAt && (!current.lastAttemptAt || attempt.completedAt > current.lastAttemptAt)) {
      current.lastAttemptAt = attempt.completedAt;
    }
  }

  return Array.from(byStudent.values())
    .map((entry) => ({
      ...entry,
      averagePercentage: Math.round((entry.averagePercentage / entry.attempts) * 100) / 100,
    }))
    .sort((a, b) => b.bestPercentage - a.bestPercentage);
}

/** Dashboard totals across every quiz owned by the teacher. */
export async function getTeacherOverview(teacherId: string) {
  const quizzes = await prisma.quiz.findMany({
    where: { teacherId },
    select: { id: true, title: true, isPublished: true, createdAt: true },
    orderBy: { createdAt: "desc" },
  });
  const quizIds = quizzes.map((quiz) => quiz.id);

  if (quizIds.length === 0) {
    return {
      totalQuizzes: 0,
      publishedQuizzes: 0,
      totalQuestions: 0,
      startedAttempts: 0,
      completedAttempts: 0,
      completionRate: 0,
      uniqueStudents: 0,
      averagePercentage: 0,
      attemptsByDay: [],
      topQuizzes: [],
      recentAttempts: [],
    };
  }

  const [totalQuestions, startedAttempts, attempts] = await Promise.all([
    prisma.question.count({ where: { quizId: { in: quizIds } } }),
    prisma.attempt.count({ where: { quizId: { in: quizIds } } }),
    prisma.attempt.findMany({
      where: { quizId: { in: quizIds }, completedAt: { not: null } },
      select: {
        id: true,
        score: true,
        totalPoints: true,
        percentage: true,
        timeTaken: true,
        completedAt: true,
        quizId: true,
        studentId: true,
        student: { select: { id: true, name: true, email: true } },
        quiz: { select: { id: true, title: true } },
      },
      orderBy: { completedAt: "desc" },
    }),
  ]);

  const completedAttempts = attempts.length;
  const uniqueStudents = new Set(attempts.map((attempt) => attempt.studentId)).size;
  const averagePercentage =
    completedAttempts > 0
      ? Math.round((attempts.reduce((sum, attempt) => sum + attempt.percentage, 0) / completedAttempts) * 100) / 100
      : 0;

  // Last 14 days, including days with zero attempts.
  const attemptsByDay: Array<{ date: string; count: number }> = [];
  for (let offset = 13; offset >= 0; offset -= 1) {
    const day = new Date();
    day.setHours(0, 0, 0, 0);
    day.setDate(day.getDate() - offset);
    const next = new Date(day);
    next.setDate(next.getDate() + 1);
    attemptsByDay.push({
      date: day.toISOString().slice(0, 10),
      count: attempts.filter(
        (attempt) => attempt.completedAt && attempt.completedAt >= day && attempt.completedAt < next,
      ).length,
    });
  }

  const perQuiz = new Map<string, { id: string; title: string; attempts: number; averagePercentage: number }>();
  for (const attempt of attempts) {
    const entry = perQuiz.get(attempt.quizId) ?? {
      id: attempt.quiz.id,
      title: attempt.quiz.title,
      attempts: 0,
      averagePercentage: 0,
    };
    entry.attempts += 1;
    entry.averagePercentage += attempt.percentage;
    perQuiz.set(attempt.quizId, entry);
  }
  const topQuizzes = Array.from(perQuiz.values())
    .map((entry) => ({
      ...entry,
      averagePercentage: Math.round((entry.averagePercentage / entry.attempts) * 100) / 100,
    }))
    .sort((a, b) => b.attempts - a.attempts)
    .slice(0, 5);

  return {
    totalQuizzes: quizzes.length,
    publishedQuizzes: quizzes.filter((quiz) => quiz.isPublished).length,
    totalQuestions,
    startedAttempts,
    completedAttempts,
    completionRate: startedAttempts > 0 ? Math.round((completedAttempts / startedAttempts) * 10000) / 100 : 0,
    uniqueStudents,
    averagePercentage,
    attemptsByDay,
    topQuizzes,
    recentAttempts: attempts.slice(0, 10).map((attempt) => ({
      id: attempt.id,
      student: attempt.student,
      quiz: attempt.quiz,
      score: attempt.score,
      totalPoints: attempt.totalPoints,
      percentage: attempt.percentage,
      timeTaken: attempt.timeTaken,
      completedAt: attempt.completedAt,
    })),
  };
}

export async function getLeaderboard(quizId: string) {
  const quiz = await prisma.quiz.findUnique({ where: { id: quizId } });
  if (!quiz) throw new AppError("Quiz not found", 404);

  // Best attempt per student (highest score, then lowest time)
  const attempts = await prisma.attempt.findMany({
    where: { quizId, completedAt: { not: null } },
    include: { student: { select: { id: true, name: true } } },
    orderBy: [{ score: "desc" }, { timeTaken: "asc" }],
  });

  // Keep only best attempt per student
  const seen = new Set<string>();
  const leaderboard: Array<{
    rank: number;
    student: { id: string; name: string };
    score: number;
    totalPoints: number;
    percentage: number;
    timeTaken: number;
    completedAt: Date | null;
  }> = [];

  for (const attempt of attempts) {
    if (!seen.has(attempt.studentId)) {
      seen.add(attempt.studentId);
      leaderboard.push({
        rank: leaderboard.length + 1,
        student: attempt.student,
        score: attempt.score,
        totalPoints: attempt.totalPoints,
        percentage: attempt.percentage,
        timeTaken: attempt.timeTaken,
        completedAt: attempt.completedAt,
      });
    }
  }

  return leaderboard;
}
