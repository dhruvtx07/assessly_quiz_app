import crypto from "crypto";
import prisma from "../config/db.js";
import { AppError } from "../middleware/errorHandler.js";
import { TimerType, AnswerReveal, QuizMode, Prisma } from "@prisma/client";
import { render, sendMail } from "./mail.service.js";
import env from "../config/env.js";

const escapeHtml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\"/g, "&quot;").replace(/'/g, "&#39;");

interface QuizFilter {
  teacherId?: string;
  published?: boolean;
  search?: string;
  category?: string;
  quizMode?: QuizMode;
  sort?: "newest" | "oldest" | "title";
  studentId?: string;
}

interface PaginationInput {
  page?: number;
  limit?: number;
}

interface QuizData {
  title?: string;
  description?: string | null;
  category?: string | null;
  timerType?: TimerType;
  timerSeconds?: number | null;
  isPublished?: boolean;
  quizMode?: QuizMode;
  revealAnswers?: AnswerReveal;
  maxAttempts?: number | null;
  scheduledAt?: string | Date | null;
  closesAt?: string | Date | null;
  resultsReleaseAt?: string | Date | null;
  negativeMarking?: boolean;
  antiCheat?: boolean;
}

function toNullableDate(v: string | Date | null | undefined): Date | null | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  return v instanceof Date ? v : new Date(v);
}

/**
 * Checks whether a quiz is locked from editing (active live session,
 * published, or already has attempts).
 */
export async function isQuizLocked(quizId: string): Promise<boolean> {
  let quiz: { isPublished: boolean; publishedAt?: Date | null } | null;
  try {
    quiz = await prisma.quiz.findUnique({ where: { id: quizId }, select: { isPublished: true, publishedAt: true } });
  } catch (error) {
    // Keep existing MySQL installations usable until the additive publishedAt
    // migration is applied. Other database errors must still surface.
    if (!(error instanceof Error) || !/publishedAt|unknown column/i.test(error.message)) throw error;
    quiz = await prisma.quiz.findUnique({ where: { id: quizId }, select: { isPublished: true } });
  }
  const [activeLive, attemptCount] = await Promise.all([
    prisma.liveSession.count({ where: { quizId, status: { in: ["WAITING", "IN_PROGRESS"] } } }),
    prisma.attempt.count({ where: { quizId } }),
  ]);
  if (activeLive > 0) return true;
  if (attemptCount > 0) return true;
  if (quiz?.isPublished || quiz?.publishedAt) return true;
  return false;
}

export async function assertQuizEditable(quizId: string): Promise<void> {
  if (await isQuizLocked(quizId)) {
    throw new AppError("Quiz is locked because it is live or has already started", 400);
  }
}

interface QuestionOption {
  text: string;
  isCorrect: boolean;
  imageUrl?: string | null;
}

export async function createQuiz(teacherId: string, data: QuizData & { title: string }) {
  if (data.isPublished) {
    throw new AppError("Add at least one question before publishing", 400);
  }
  return prisma.quiz.create({
    data: {
      ...data,
      scheduledAt: toNullableDate(data.scheduledAt),
      closesAt: toNullableDate(data.closesAt),
      resultsReleaseAt: toNullableDate(data.resultsReleaseAt),
      teacherId,
      maxAttempts: data.maxAttempts ?? null,
    },
    include: { questions: true },
  });
}

export async function getQuizzes(
  { teacherId, published, search, category, quizMode, sort = "newest", studentId }: QuizFilter = {},
  { page = 1, limit = 20 }: PaginationInput = {}
) {
  const where: Prisma.QuizWhereInput = {};
  if (teacherId) where.teacherId = teacherId;
  if (published !== undefined) where.isPublished = published;
  if (category) where.category = category;
  if (quizMode) {
    where.quizMode = quizMode === "BOTH" ? "BOTH" : { in: [quizMode, "BOTH"] };
  }
  if (search && search.trim()) {
    const term = search.trim();
    where.OR = [
      { title: { contains: term } },
      { description: { contains: term } },
      { category: { contains: term } },
    ];
  }

  const safeLimit = Math.min(Math.max(limit, 1), 100);
  const safePage = Math.max(page, 1);
  const skip = (safePage - 1) * safeLimit;

  const orderBy: Prisma.QuizOrderByWithRelationInput =
    sort === "oldest" ? { createdAt: "asc" } : sort === "title" ? { title: "asc" } : { createdAt: "desc" };

  const [items, total] = await prisma.$transaction([
    prisma.quiz.findMany({
      where,
      take: safeLimit,
      skip,
      include: {
        teacher: { select: { id: true, name: true } },
        _count: { select: { questions: true, attempts: { where: { completedAt: { not: null } } } } },
        ...(studentId
          ? {
              attempts: {
                where: { studentId, completedAt: { not: null } },
                select: { id: true, score: true, totalPoints: true, percentage: true, completedAt: true },
                orderBy: { completedAt: "desc" },
              },
            }
          : {}),
      },
      orderBy,
    }),
    prisma.quiz.count({ where }),
  ]);

  const enriched = await Promise.all(items.map(async (item) => {
    const studentAttempts = (item as unknown as { attempts?: Array<{ id: string }> }).attempts;
    const base = studentAttempts
      ? (() => {
          const { attempts: _dropped, ...rest } = item as unknown as Record<string, unknown>;
          return {
            ...rest,
            myAttemptCount: studentAttempts.length,
            lastAttemptId: studentAttempts[0]?.id ?? null,
          };
        })()
      : item;
    if (!teacherId) return base;
    return {
      ...base,
      isLocked: await isQuizLocked(item.id),
    };
  }));

  return {
    items: enriched,
    meta: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
}

/**
 * `viewerIsTeacher` unlocks the answer key. Students only receive correctness
 * data when the quiz is configured to reveal answers during the attempt.
 */
export async function getQuizById(id: string, viewerIsTeacher = false, viewerUserId?: string) {
  const quiz = await prisma.quiz.findUnique({
    where: { id },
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
      teacher: { select: { id: true, name: true } },
      _count: { select: { questions: true, attempts: { where: { completedAt: { not: null } } } } },
    },
  });
  if (!quiz) throw new AppError("Quiz not found", 404);

  // Drafts are private to their teacher.
  if (!viewerIsTeacher && !quiz.isPublished) {
    throw new AppError("Quiz not found", 404);
  }

  let extra: Record<string, unknown> = {};
  if (viewerIsTeacher) {
    extra.isLocked = await isQuizLocked(id);
  }
  if (!viewerIsTeacher && viewerUserId) {
    const myAttempts = await prisma.attempt.findMany({
      where: { quizId: id, studentId: viewerUserId, completedAt: { not: null } },
      select: { id: true },
      orderBy: { completedAt: "desc" },
    });
    extra.myAttemptCount = myAttempts.length;
    extra.lastAttemptId = myAttempts[0]?.id ?? null;
  }

  if (viewerIsTeacher || quiz.revealAnswers === "DURING_ATTEMPT") return { ...quiz, ...extra };

  return {
    ...quiz,
    ...extra,
    questions: quiz.questions.map((question) => {
      const options = (question.options as unknown as QuestionOption[] | null) ?? null;
      // Omit the answer key fields entirely for students who are not allowed
      // to see them — do not merely send them as null.
      const safeQuestion = { ...question } as Partial<typeof question>;
      delete safeQuestion.correctAnswer;
      return {
        ...safeQuestion,
        options:
          options?.map((option) => ({
            text: option.text,
            ...(option.imageUrl ? { imageUrl: option.imageUrl } : {}),
          })) ?? null,
      };
    }),
  };
}

export async function updateQuiz(id: string, teacherId: string, data: QuizData) {
  const quiz = await prisma.quiz.findUnique({ where: { id } });
  if (!quiz) throw new AppError("Quiz not found", 404);
  if (quiz.teacherId !== teacherId) throw new AppError("Not authorized", 403);

  // Once a quiz has started, structural settings are immutable. Publication
  // state, results release, and the response window remain teacher controls.
  const keys = Object.keys(data).filter((k) => data[k as keyof QuizData] !== undefined);
  const onlyLifecycleControls = keys.length > 0 && keys.every((k) => ["closesAt", "isPublished", "resultsReleaseAt"].includes(k));
  const locked = await isQuizLocked(id);
  if (locked && !onlyLifecycleControls) {
    await assertQuizEditable(id);
  }

  // Publishing an empty quiz produces a dead link for students.
  if (data.isPublished === true) {
    const questionCount = await prisma.question.count({ where: { quizId: id } });
    if (questionCount === 0) {
      throw new AppError("Add at least one question before publishing", 400);
    }
  }

  const updateData = {
    ...data,
    ...(data.isPublished === true && !quiz.publishedAt ? { publishedAt: new Date() } : {}),
    scheduledAt: toNullableDate(data.scheduledAt),
    closesAt: toNullableDate(data.closesAt),
    resultsReleaseAt: toNullableDate(data.resultsReleaseAt),
  };
  let updated;
  try {
    updated = await prisma.quiz.update({ where: { id }, data: updateData, include: { questions: { orderBy: { order: "asc" } } } });
  } catch (error) {
    if (!(error instanceof Error) || !/publishedAt|unknown column/i.test(error.message)) throw error;
    const { publishedAt: _publishedAt, ...legacyData } = updateData;
    updated = await prisma.quiz.update({ where: { id }, data: legacyData, include: { questions: { orderBy: { order: "asc" } } } });
  }
  // Preserve the structural lock in the response when a published quiz is
  // unpublished. This prevents the editor from re-enabling fields after the
  // lifecycle control changes, while publish/unpublish remains available.
  return { ...updated, isLocked: locked || quiz.isPublished || data.isPublished === true };
}

export async function deleteQuiz(id: string, teacherId: string) {
  const quiz = await prisma.quiz.findUnique({ where: { id } });
  if (!quiz) throw new AppError("Quiz not found", 404);
  if (quiz.teacherId !== teacherId) throw new AppError("Not authorized", 403);

  // Attempts and live sessions intentionally do not cascade from Quiz in the
  // schema. Remove dependants explicitly so deletion works for locked or
  // previously attempted quizzes as well.
  return prisma.$transaction(async (tx) => {
    const sessions = await tx.liveSession.findMany({ where: { quizId: id }, select: { id: true } });
    const sessionIds = sessions.map((session) => session.id);
    if (sessionIds.length) {
      await tx.attempt.deleteMany({ where: { liveSessionId: { in: sessionIds } } });
      await tx.liveSession.deleteMany({ where: { id: { in: sessionIds } } });
    }
    await tx.attempt.deleteMany({ where: { quizId: id } });
    await tx.quizInvite.deleteMany({ where: { quizId: id } });
    return tx.quiz.delete({ where: { id } });
  });
}

export async function sendQuizInvites(
  quizId: string,
  teacherId: string,
  emails: string[],
  expiresAt?: string | null,
) {
  const quiz = await prisma.quiz.findUnique({
    where: { id: quizId },
    select: { id: true, title: true, teacherId: true, isPublished: true },
  });
  if (!quiz) throw new AppError("Quiz not found", 404);
  if (quiz.teacherId !== teacherId) throw new AppError("Not authorized", 403);

  const expiryDate = expiresAt ? new Date(expiresAt) : null;
  const uniqueEmails = [...new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean))];

  const results = await Promise.all(
    uniqueEmails.map(async (email) => {
      const token = crypto.randomBytes(16).toString("hex");
      // Always create a new invite: re-sending to the same address must show up
      // as a separate attempt in the teacher's invite stats, not overwrite the
      // previous send (and invalidate its link).
      const invite = await prisma.quizInvite.create({
        data: { quizId, email, token, expiresAt: expiryDate },
      });

      // The invite token is what the public share page resolves. Sending the
      // raw quiz id here produced a link the share resolver rejected as
      // "invalid or expired".
      const shareUrl = `${env.FRONTEND_URL}/share/${invite.token}`;
      const expiryText = expiryDate ? ` (expires ${expiryDate.toLocaleString()})` : "";
      const brandValues = {
        brandName: escapeHtml(env.BRAND_NAME),
        primaryColor: env.BRAND_PRIMARY_COLOR,
        surfaceColor: env.BRAND_SURFACE_COLOR,
        backgroundColor: env.BRAND_BACKGROUND_COLOR,
        textColor: env.BRAND_TEXT_COLOR,
        mutedColor: env.BRAND_MUTED_COLOR,
        quizTitle: escapeHtml(quiz.title),
        shareUrl: escapeHtml(shareUrl),
        expiryNotice: expiryDate ? `This invitation expires ${escapeHtml(expiryDate.toLocaleString())}.` : "There is no expiry date for this invitation.",
      };
      const delivered = await sendMail({
        to: email,
        subject: `${env.BRAND_NAME} - ${env.EMAIL_SUBJECT_QUIZ_INVITE}: ${quiz.title}`,
        html: render("quiz-invite", brandValues),
        text: `You have been invited to take the quiz "${quiz.title}"${expiryText}. Open: ${shareUrl}`,
      });

      return { ...invite, delivered };
    }),
  );

  return results;
}

export async function listQuizInvites(quizId: string, teacherId: string) {
  const quiz = await prisma.quiz.findUnique({ where: { id: quizId }, select: { id: true, teacherId: true } });
  if (!quiz) throw new AppError("Quiz not found", 404);
  if (quiz.teacherId !== teacherId) throw new AppError("Not authorized", 403);

  const invites = await prisma.quizInvite.findMany({
    where: { quizId },
    orderBy: [{ sentAt: "desc" }, { id: "desc" }],
  });

  if (invites.length === 0) return [];

  const inviteEmails = [...new Set(invites.map((i) => i.email))];
  const attempts = await prisma.attempt.findMany({
    where: {
      quizId,
      completedAt: { not: null },
      student: { email: { in: inviteEmails } },
    },
    include: { student: { select: { email: true } } },
    orderBy: { completedAt: "asc" },
  });

  // Match each completed attempt to the most recent invite that was sent at or
  // before it. This keeps re-sent invites independent: the invite that led to
  // the attempt shows "Attempted", while a newer re-send stays pending/opened.
  const invitesByEmail = new Map<string, typeof invites>();
  for (const inv of invites) {
    const key = inv.email.toLowerCase();
    const list = invitesByEmail.get(key);
    if (list) list.push(inv);
    else invitesByEmail.set(key, [inv]);
  }
  for (const list of invitesByEmail.values()) {
    list.sort((a, b) => a.sentAt.getTime() - b.sentAt.getTime());
  }

  const attemptByInviteId = new Map<string, (typeof attempts)[number]>();
  for (const attempt of attempts) {
    if (!attempt.completedAt) continue;
    const candidates = invitesByEmail.get(attempt.student.email.toLowerCase());
    if (!candidates) continue;

    let chosen: (typeof invites)[number] | undefined;
    for (const inv of candidates) {
      if (inv.sentAt <= attempt.completedAt) chosen = inv;
      else break;
    }
    if (chosen) attemptByInviteId.set(chosen.id, attempt);
  }

  const now = new Date();
  return invites.map((inv) => {
    const attempt = attemptByInviteId.get(inv.id);
    return {
      id: inv.id,
      email: inv.email,
      sentAt: inv.sentAt,
      expiresAt: inv.expiresAt,
      openedAt: inv.openedAt,
      isExpired: inv.expiresAt ? inv.expiresAt < now : false,
      attempted: Boolean(attempt),
      attemptedAt: attempt?.completedAt ?? null,
      score: attempt?.score ?? null,
      totalPoints: attempt?.totalPoints ?? null,
      percentage: attempt?.percentage ?? null,
    };
  });
}
