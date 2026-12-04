import jwt from "jsonwebtoken";
import prisma from "../config/db.js";
import env from "../config/env.js";
import { AppError } from "../middleware/errorHandler.js";
import { sanitizeAttemptForStudent } from "./attempt.service.js";

export type ShareKind = "quiz" | "live" | "scorecard";

interface ShareTokenPayload extends jwt.JwtPayload {
  scope: "share";
  kind: ShareKind;
  id: string;
  sub: string;
}

const SHARE_SCOPE = "share";
const SHARE_KINDS: ShareKind[] = ["quiz", "live", "scorecard"];

function signShareToken(payload: Omit<ShareTokenPayload, "scope">): string {
  return jwt.sign({ ...payload, scope: SHARE_SCOPE }, env.SHARE_TOKEN_SECRET, {
    expiresIn: `${env.SHARE_TOKEN_TTL_DAYS}d`,
  });
}

function decodeExpiry(token: string): string | null {
  const decoded = jwt.decode(token);
  if (!decoded || typeof decoded === "string" || !decoded.exp) return null;
  return new Date(decoded.exp * 1000).toISOString();
}

/**
 * Mint a public share link. The caller must own the resource (or, for a
 * scorecard, be the student who sat the attempt or the quiz's teacher).
 */
export async function createShareLink(userId: string, kind: ShareKind, id: string) {
  if (!SHARE_KINDS.includes(kind)) {
    throw new AppError("Unknown share type", 400);
  }

  if (kind === "quiz") {
    const quiz = await prisma.quiz.findUnique({
      where: { id },
      select: { teacherId: true, isPublished: true, _count: { select: { questions: true } } },
    });
    if (!quiz) throw new AppError("Quiz not found", 404);
    if (quiz.teacherId !== userId) throw new AppError("Not authorized", 403);
    if (!quiz.isPublished) {
      throw new AppError("Publish the quiz before sharing it", 400);
    }
    if (quiz._count.questions === 0) {
      throw new AppError("Add at least one question before sharing", 400);
    }
  } else if (kind === "live") {
    const session = await prisma.liveSession.findUnique({
      where: { id },
      select: { teacherId: true, status: true },
    });
    if (!session) throw new AppError("Live session not found", 404);
    if (session.teacherId !== userId) throw new AppError("Not authorized", 403);
    if (session.status === "FINISHED") {
      throw new AppError("This live session has already ended", 400);
    }
  } else {
    const attempt = await prisma.attempt.findUnique({
      where: { id },
      select: {
        studentId: true,
        completedAt: true,
        quiz: { select: { teacherId: true } },
      },
    });
    if (!attempt) throw new AppError("Attempt not found", 404);
    if (attempt.studentId !== userId && attempt.quiz.teacherId !== userId) {
      throw new AppError("Not authorized", 403);
    }
    if (!attempt.completedAt) {
      throw new AppError("Finish the attempt before sharing the scorecard", 400);
    }
  }

  const token = signShareToken({ kind, id, sub: userId });
  return {
    token,
    kind,
    path: `/share/${token}`,
    expiresAt: decodeExpiry(token),
  };
}

async function resolveQuizPayload(quizId: string) {
  const quiz = await prisma.quiz.findUnique({
    where: { id: quizId },
    include: {
      teacher: { select: { name: true } },
      _count: { select: { questions: true } },
    },
  });
  if (!quiz || !quiz.isPublished) {
    throw new AppError("This quiz is no longer available", 404);
  }

  return {
    kind: "quiz" as const,
    sharedBy: quiz.teacher.name,
    quiz: {
      id: quiz.id,
      title: quiz.title,
      description: quiz.description,
      category: quiz.category,
      timerType: quiz.timerType,
      timerSeconds: quiz.timerSeconds,
      revealAnswers: quiz.revealAnswers,
      questionCount: quiz._count.questions,
      teacherName: quiz.teacher.name,
      updatedAt: quiz.updatedAt,
    },
  };
}

/**
 * Email invites are opaque random tokens stored on QuizInvite. Enforce the
 * teacher-chosen expiry and record the first open so the teacher's invite
 * stats move from "Pending" to "Opened" once the recipient views the link.
 */
async function resolveInviteToken(token: string) {
  const invite = await prisma.quizInvite.findUnique({
    where: { token },
    select: { id: true, quizId: true, expiresAt: true, openedAt: true },
  });
  if (!invite) return null;

  if (invite.expiresAt && invite.expiresAt < new Date()) {
    throw new AppError("This invite link has expired", 410);
  }

  const payload = await resolveQuizPayload(invite.quizId);

  if (!invite.openedAt) {
    await prisma.quizInvite.updateMany({
      where: { id: invite.id, openedAt: null },
      data: { openedAt: new Date() },
    });
  }

  return payload;
}

/**
 * Resolve a public share token to the data needed by the public share page.
 * No authentication: the token itself is the capability.
 */
export async function resolveShareToken(token: string) {
  let payload: ShareTokenPayload | null = null;
  try {
    payload = jwt.verify(token, env.SHARE_TOKEN_SECRET) as ShareTokenPayload;
  } catch {
    // Not a signed share token — fall through to invite-token resolution.
  }

  if (!payload) {
    // Email invites use an opaque random token (QuizInvite.token), not a
    // signed share JWT. Resolve those too and record the first open.
    const invitePayload = await resolveInviteToken(token);
    if (invitePayload) return invitePayload;

    // Backwards compatibility: earlier invite emails linked the raw quiz id.
    // Keep those links working now that new emails use the invite token.
    const legacyQuiz = await prisma.quiz.findUnique({ where: { id: token }, select: { id: true } });
    if (legacyQuiz) return resolveQuizPayload(legacyQuiz.id);

    throw new AppError("This share link is invalid or has expired", 410);
  }

  if (payload.scope !== SHARE_SCOPE || !SHARE_KINDS.includes(payload.kind) || !payload.id) {
    throw new AppError("This share link is invalid", 410);
  }

  if (payload.kind === "quiz") {
    return resolveQuizPayload(payload.id);
  }

  if (payload.kind === "live") {
    const session = await prisma.liveSession.findUnique({
      where: { id: payload.id },
      include: {
        teacher: { select: { name: true } },
        quiz: {
          select: {
            id: true,
            title: true,
            description: true,
            _count: { select: { questions: true } },
          },
        },
        _count: { select: { participants: true } },
      },
    });
    if (!session) {
      throw new AppError("This live session is no longer available", 404);
    }

    return {
      kind: "live" as const,
      sharedBy: session.teacher.name,
      session: {
        id: session.id,
        joinCode: session.joinCode,
        status: session.status,
        participantCount: session._count.participants,
        startedAt: session.startedAt,
        quiz: {
          id: session.quiz.id,
          title: session.quiz.title,
          description: session.quiz.description,
          questionCount: session.quiz._count.questions,
        },
      },
    };
  }

  const attempt = await prisma.attempt.findUnique({
    where: { id: payload.id },
    include: {
      quiz: {
        select: { id: true, title: true, teacherId: true, revealAnswers: true },
      },
      student: { select: { id: true, name: true } },
      answers: {
        include: {
          question: {
            select: {
              id: true,
              type: true,
              text: true,
              imageUrl: true,
              options: true,
              correctAnswer: true,
              points: true,
            },
          },
        },
        orderBy: { question: { order: "asc" } },
      },
    },
  });
  if (!attempt || !attempt.completedAt) {
    throw new AppError("This scorecard is no longer available", 404);
  }

  // Passing an empty viewer id makes the sanitizer treat this as a non-teacher
  // view, so quizzes set to NEVER still hide the answer key in public shares.
  const sanitized = sanitizeAttemptForStudent(attempt, "");

  const sharer = await prisma.user.findUnique({
    where: { id: payload.sub },
    select: { name: true },
  });

  return {
    kind: "scorecard" as const,
    sharedBy: sharer?.name ?? "Someone",
    attempt: sanitized,
  };
}
