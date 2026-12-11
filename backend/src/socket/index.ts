import { Server, Socket } from "socket.io";
import prisma from "../config/db.js";
import { Prisma } from "@prisma/client";
import { verifyAccessToken, verifyToken } from "../utils/jwt.js";
import { Question } from "@prisma/client";
import logger from "../utils/logger.js";

interface SocketUser {
  id: string;
  role: string;
}

interface AuthenticatedSocket extends Socket {
  user: SocketUser;
  sessionId?: string;
}

interface LiveAnswerEntry {
  studentId: string;
  questionId: string;
  selectedOption: number | number[] | null;
  textAnswer?: string | null;
  isCorrect: boolean;
}

interface LiveResultInternal {
  studentId: string;
  studentName: string;
  score: number;
  totalPoints: number;
  percentage: number;
  attemptId: string;
}

interface SessionSnapshot {
  session: {
    id: string;
    quizId: string;
    teacherId: string;
    joinCode: string;
    status: string;
    currentQuestion: number;
    showResults: boolean;
    showLeaderboard: boolean;
    requireAdmission: boolean;
    questionStartedAt?: string | null;
    questionEndsAt?: string | null;
    quiz?: { id: string; title: string };
  };
  currentQuestion: ReturnType<typeof sanitizeQuestion> | null;
  questionIndex: number;
  totalQuestions: number;
  participants: { studentId: string; name: string; online: boolean; admitted: boolean }[];
  answers: LiveAnswerEntry[];
  sessionFinished: boolean;
  sessionResults: LiveResultInternal[];
  teacherOnline: boolean;
  questionEndsAt: string | null;
}

// In-memory grace timers: sessionId -> timer handle
const teacherGraceTimers = new Map<string, ReturnType<typeof setTimeout>>();
const TEACHER_GRACE_MS = 3 * 60_000;

// In-memory live question timers: sessionId -> timeout handle. The authoritative
// deadline is persisted on LiveSession.questionEndsAt so restarts can rebuild it.
const liveQuestionTimers = new Map<string, ReturnType<typeof setTimeout>>();

/** Read a named cookie out of the handshake Cookie header. */
function readHandshakeCookie(cookieHeader: string | undefined, name: string): string | undefined {
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return undefined;
}

export function setupSocket(io: Server): void {
  // Authenticate socket connections — access_token cookie first (Phase 4),
  // explicit auth.token as fallback (legacy clients).
  io.use(async (socket, next) => {
    try {
      const bearer = (socket.handshake.auth as { token?: string | null }).token;
      const cookieToken = readHandshakeCookie(socket.handshake.headers.cookie, "access_token");
      const candidates = [bearer, cookieToken].filter(
        (value): value is string => typeof value === "string" && value.length > 0,
      );
      if (candidates.length === 0) return next(new Error("Authentication required"));

      let userId: string | null = null;
      for (const token of candidates) {
        try {
          userId = verifyAccessToken(token).sub;
          break;
        } catch {
          try {
            userId = verifyToken(token).id; // legacy single-secret token
            break;
          } catch {
            // try next candidate
          }
        }
      }
      if (!userId) return next(new Error("Invalid token"));

      const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true } });
      if (!user) return next(new Error("Invalid token"));

      (socket as AuthenticatedSocket).user = { id: user.id, role: user.role };
      next();
    } catch {
      next(new Error("Invalid token"));
    }
  });

  io.on("connection", (rawSocket) => {
    const socket = rawSocket as AuthenticatedSocket;
    logger.info({ userId: socket.user.id }, "Socket connected");

    // ── Teacher creates a live session ─────────────────────────────────
    socket.on("create-session", async ({ quizId, requireAdmission }: { quizId: string; requireAdmission?: boolean }, callback: (res: object) => void) => {
      logger.info({ userId: socket.user.id, quizId }, "create-session received");
      try {
        // Prevent duplicate active sessions for this teacher
        const existing = await prisma.liveSession.findFirst({
          where: { teacherId: socket.user.id, status: { in: ["WAITING", "IN_PROGRESS"] } },
        });
        if (existing) {
          logger.info({ userId: socket.user.id, existingId: existing.id }, "create-session blocked: active session exists");
          return callback({ success: false, error: "active_session_exists", sessionId: existing.id });
        }

        const previousFinished = await prisma.liveSession.findFirst({
          where: { teacherId: socket.user.id, status: "FINISHED" },
          orderBy: { createdAt: "desc" },
          select: { id: true },
        });

        const joinCode = generateJoinCode();
        const created = await prisma.liveSession.create({
          data: { quizId, teacherId: socket.user.id, joinCode, requireAdmission: Boolean(requireAdmission) },
        });

        socket.join(`session:${created.id}`);
        socket.sessionId = created.id;
        cancelGraceTimer(created.id);

        const snapshot = await buildSnapshot(created.id);
        if (previousFinished) {
          io.to(`session:${previousFinished.id}`).emit("session-replaced");
        }
        callback({ success: true, snapshot });
      } catch (err) {
        callback({ success: false, error: (err as Error).message });
      }
    });

    // ── Student joins a live session ───────────────────────────────────
    socket.on("join-session", async ({ joinCode }: { joinCode: string }, callback: (res: object) => void) => {
      try {
        const session = await prisma.liveSession.findUnique({
          where: { joinCode },
          include: { quiz: { select: { id: true, title: true, maxAttempts: true } } },
        });
        if (!session) return callback({ success: false, error: "Session not found" });
        if (session.status === "FINISHED") return callback({ success: false, error: "Session has ended" });

        if (session.quiz.maxAttempts != null) {
          const existingParticipant = await prisma.liveParticipant.findUnique({
            where: { sessionId_studentId: { sessionId: session.id, studentId: socket.user.id } },
            select: { id: true },
          });
          if (!existingParticipant) {
            const attemptCount = await prisma.attempt.count({
              where: { quizId: session.quiz.id, studentId: socket.user.id, completedAt: { not: null } },
            });
            if (attemptCount >= session.quiz.maxAttempts) {
              return callback({ success: false, error: "Maximum attempts reached for this quiz" });
            }
          }
        }

        const user = await prisma.user.findUnique({
          where: { id: socket.user.id },
          select: { id: true, name: true },
        });
        if (!user) return callback({ success: false, error: "User not found" });

        // Upsert participant — idempotent on re-join. MySQL can still report
        // a duplicate-key error when two join packets race, so recover by
        // updating the row that won the concurrent insert.
        let participant;
        try {
          participant = await prisma.liveParticipant.upsert({
            where: { sessionId_studentId: { sessionId: session.id, studentId: socket.user.id } },
            update: { online: true, leftAt: null },
            create: {
              sessionId: session.id,
              studentId: socket.user.id,
              name: user.name,
              online: true,
              admitted: !session.requireAdmission,
            },
          });
        } catch (err) {
          if (!(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== "P2002") throw err;
          participant = await prisma.liveParticipant.update({
            where: { sessionId_studentId: { sessionId: session.id, studentId: socket.user.id } },
            data: { online: true, leftAt: null },
          });
        }

        socket.join(`session:${session.id}`);
        socket.sessionId = session.id;

        // Notify teacher (everyone else in the room)
        socket.to(`session:${session.id}`).emit("participant-update", {
          studentId: user.id,
          name: user.name,
          online: true,
          admitted: participant.admitted,
        });

        const snapshot = await buildSnapshot(session.id);
        callback({ success: true, snapshot, admitted: participant.admitted });
      } catch (err) {
        logger.error({ err, userId: socket.user.id, joinCode }, "live session join failed");
        callback({ success: false, error: "Unable to join this live session. Please try again." });
      }
    });

    // ── Teacher admits or removes a student in waiting room ─────────────
    socket.on("admit-participant", async ({ sessionId, studentId }: { sessionId: string; studentId: string }, callback?: (res: object) => void) => {
      try {
        const session = await prisma.liveSession.findUnique({ where: { id: sessionId } });
        if (!session || session.teacherId !== socket.user.id) {
          return callback?.({ success: false, error: "Unauthorized" });
        }
        const existing = await prisma.liveParticipant.findUnique({
          where: { sessionId_studentId: { sessionId, studentId } },
        });
        if (!existing || !existing.online) {
          return callback?.({ success: false, error: "Student is offline" });
        }
        const updated = await prisma.liveParticipant.update({
          where: { sessionId_studentId: { sessionId, studentId } },
          data: { admitted: true },
        });
        io.to(`session:${sessionId}`).emit("participant-admitted", { studentId });
        io.to(`session:${sessionId}`).emit("participant-update", {
          studentId,
          name: updated.name,
          online: updated.online,
          admitted: true,
        });
        callback?.({ success: true });
      } catch (err) {
        callback?.({ success: false, error: (err as Error).message });
      }
    });

    socket.on("remove-participant", async ({ sessionId, studentId }: { sessionId: string; studentId: string }, callback?: (res: object) => void) => {
      try {
        const session = await prisma.liveSession.findUnique({ where: { id: sessionId } });
        if (!session || session.teacherId !== socket.user.id) {
          return callback?.({ success: false, error: "Unauthorized" });
        }
        await prisma.liveParticipant.deleteMany({
          where: { sessionId, studentId },
        });
        io.to(`session:${sessionId}`).emit("participant-removed", { studentId });
        // Also notify any socket belonging to this student even if it was mid-reconnect
        for (const [, raw] of io.sockets.sockets) {
          const client = raw as AuthenticatedSocket;
          if (client.user?.id === studentId && client.sessionId === sessionId) {
            client.emit("participant-removed", { studentId });
            client.leave(`session:${sessionId}`);
            client.sessionId = undefined;
          }
        }
        callback?.({ success: true });
      } catch (err) {
        callback?.({ success: false, error: (err as Error).message });
      }
    });

    // ── Resume an existing active session (teacher or student) ─────────
    socket.on("resume-session", async ({ sessionId }: { sessionId: string }, callback: (res: object) => void) => {
      try {
        const session = await prisma.liveSession.findUnique({ where: { id: sessionId } });
        if (!session) return callback({ success: false, error: "Session not found" });
        // Allow FINISHED sessions — they may still be in the result phase (teacher
        // hasn't called end-session yet). Presence updates are skipped for finished sessions.
        if (session.status !== "WAITING" && session.status !== "IN_PROGRESS" && session.status !== "FINISHED") {
          return callback({ success: false, error: "Session has ended" });
        }

        const isActive = session.status !== "FINISHED";

        if (socket.user.role === "TEACHER") {
          if (session.teacherId !== socket.user.id) {
            return callback({ success: false, error: "Unauthorized" });
          }
          if (isActive) {
            // Cancel grace timer — teacher is back
            cancelGraceTimer(session.id);
            socket.to(`session:${session.id}`).emit("teacher-status", { online: true });
          }
          socket.join(`session:${session.id}`);
          socket.sessionId = session.id;
        } else {
          // Student resume — do not re-create a declined/removed participant
          const existingParticipant = await prisma.liveParticipant.findUnique({
            where: { sessionId_studentId: { sessionId: session.id, studentId: socket.user.id } },
          });
          if (!existingParticipant) {
            return callback({ success: false, error: "You are no longer part of this session." });
          }

          await prisma.liveParticipant.update({
            where: { sessionId_studentId: { sessionId: session.id, studentId: socket.user.id } },
            data: { online: true, leftAt: null },
          });

          socket.to(`session:${session.id}`).emit("participant-update", {
            studentId: socket.user.id,
            name: existingParticipant.name,
            online: true,
            admitted: existingParticipant.admitted,
          });

          socket.join(`session:${session.id}`);
          socket.sessionId = session.id;
        }

        const snapshot = await buildSnapshot(session.id);
        await ensureLiveTimer(io, session.id);
        callback({ success: true, snapshot });
      } catch (err) {
        callback({ success: false, error: (err as Error).message });
      }
    });

    // ── Explicit leave (page unload / navigate away) ───────────────────
    socket.on("leave-session", () => {
      handleLeave(socket, io).catch((err) =>
        logger.error({ err, userId: socket.user.id }, "Error in leave-session handler")
      );
    });

    // ── Teacher starts the session ─────────────────────────────────────
    socket.on("start-session", async (arg1: { sessionId?: string } | ((res: object) => void), arg2?: (res: object) => void) => {
      const callback = typeof arg1 === "function" ? arg1 : arg2!;
      const payload = typeof arg1 === "object" && arg1 !== null ? arg1 : {};
      try {
        const targetSessionId = socket.sessionId ?? payload.sessionId;
        if (!targetSessionId) return callback({ success: false, error: "No active session" });
        const existing = await prisma.liveSession.findUnique({
          where: { id: targetSessionId },
          select: { id: true, teacherId: true },
        });
        if (!existing || existing.teacherId !== socket.user.id) {
          return callback({ success: false, error: "Unauthorized" });
        }
        socket.join(`session:${targetSessionId}`);
        socket.sessionId = targetSessionId;

        const session = await prisma.liveSession.findUnique({
          where: { id: targetSessionId },
          include: { quiz: { include: { questions: { orderBy: { order: "asc" } } } } },
        });
        if (!session) return callback({ success: false, error: "Session not found" });

        const startedAt = new Date();
        const question = session.quiz.questions[0];
        const endsAt = computeQuestionEnd(session.quiz, startedAt);
        await prisma.liveSession.update({
          where: { id: targetSessionId },
          data: {
            status: "IN_PROGRESS",
            currentQuestion: 0,
            startedAt,
            questionStartedAt: startedAt,
            questionEndsAt: endsAt,
          },
        });

        if (question) {
          io.to(`session:${session.id}`).emit("question", {
            index: 0,
            total: session.quiz.questions.length,
            question: sanitizeQuestion(question),
            endsAt: endsAt?.toISOString() ?? null,
          });
        }

        scheduleLiveTimer(io, session.id, endsAt);
        callback({ success: true, endsAt: endsAt?.toISOString() ?? null });
      } catch (err) {
        callback({ success: false, error: (err as Error).message });
      }
    });

    // ── Teacher advances to next question ──────────────────────────────
    socket.on("next-question", async (callback: (res: object) => void) => {
      try {
        const result = await advanceLiveSession(io, socket.sessionId!, false);
        if (result.error) return callback({ success: false, error: result.error });
        callback({
          success: true,
          finished: result.finished,
          results: result.results,
          endsAt: result.endsAt ?? null,
        });
      } catch (err) {
        callback({ success: false, error: (err as Error).message });
      }
    });

    // ── Student submits an answer in live session ──────────────────────
    socket.on(
      "live-answer",
      async (
        {
          questionId,
          selectedOption,
          textAnswer,
        }: { questionId: string; selectedOption?: number | number[] | null; textAnswer?: string | null },
        callback: (res: object) => void
      ) => {
        try {
          const session = await prisma.liveSession.findUnique({
            where: { id: socket.sessionId },
            include: { quiz: { include: { questions: true } } },
          });
          if (!session) return callback({ success: false, error: "Session not found" });

          const question = session.quiz.questions.find((q) => q.id === questionId);
          if (!question) return callback({ success: false, error: "Question not found" });

          const options = question.options as Array<{ text: string; isCorrect: boolean }> | null;
          const selectedIndices = Array.isArray(selectedOption)
            ? [...new Set(selectedOption)].sort((a, b) => a - b)
            : [];

          let isCorrect = false;
          if (question.type === "MCQ" || question.type === "TRUE_FALSE") {
            if (options) {
              const correctIndex = options.findIndex((opt) => opt.isCorrect);
              isCorrect = selectedOption === correctIndex;
            }
          } else if (question.type === "MULTI_SELECT") {
            const correctIndices = (options ?? [])
              .map((option, index) => (option.isCorrect ? index : -1))
              .filter((index) => index >= 0);
            isCorrect =
              selectedIndices.length === correctIndices.length &&
              selectedIndices.every((index, position) => index === correctIndices[position]);
          } else if (question.type === "FILL_BLANK" || question.type === "SHORT_ANSWER") {
            isCorrect =
              !!question.correctAnswer &&
              question.correctAnswer.trim().toLowerCase() === textAnswer?.trim().toLowerCase();
          } else if (question.type === "NUMERIC" && textAnswer != null) {
            isCorrect =
              question.correctAnswer != null &&
              Number.isFinite(Number(textAnswer)) &&
              Math.abs(Number(textAnswer) - Number(question.correctAnswer)) <= 1e-6;
          }

          socket.to(`session:${session.id}`).emit("answer-received", {
            studentId: socket.user.id,
            questionId,
            selectedOption,
            textAnswer: textAnswer ?? null,
            isCorrect,
          });

          await prisma.liveAnswer.upsert({
            where: {
              sessionId_studentId_questionId: {
                sessionId: socket.sessionId!,
                studentId: socket.user.id,
                questionId,
              },
            },
            update: {
              selectedOption:
                typeof selectedOption === "number"
                  ? selectedOption
                  : selectedIndices[0] ?? null,
              textAnswer:
                question.type === "MULTI_SELECT" && Array.isArray(selectedOption)
                  ? JSON.stringify(selectedIndices)
                  : textAnswer ?? null,
              isCorrect,
            },
            create: {
              sessionId: socket.sessionId!,
              studentId: socket.user.id,
              questionId,
              selectedOption:
                typeof selectedOption === "number"
                  ? selectedOption
                  : selectedIndices[0] ?? null,
              textAnswer:
                question.type === "MULTI_SELECT" && Array.isArray(selectedOption)
                  ? JSON.stringify(selectedIndices)
                  : textAnswer ?? null,
              isCorrect,
            },
          });

          callback({
            success: true,
            // Only reveal per-answer correctness when the quiz explicitly allows
            // it during the attempt; the teacher still receives the flag above.
            ...(session.quiz.revealAnswers === "DURING_ATTEMPT" ? { isCorrect } : {}),
          });
        } catch (err) {
          callback({ success: false, error: (err as Error).message });
        }
      }
    );

    // ── Teacher toggles result/leaderboard visibility ──────────────────
    socket.on(
      "set-session-state",
      async (
        { showResults, showLeaderboard }: { showResults: boolean; showLeaderboard: boolean },
        callback: (res: object) => void
      ) => {
        try {
          // Persist to DB so reconnecting students receive the correct state
          await prisma.liveSession.update({
            where: { id: socket.sessionId },
            data: { showResults, showLeaderboard },
          });
          socket.to(`session:${socket.sessionId}`).emit("session-state", { showResults, showLeaderboard });
          callback({ success: true });
        } catch (err) {
          callback({ success: false, error: (err as Error).message });
        }
      }
    );

    // ── Teacher ends session (explicit terminate) ──────────────────────
    socket.on("end-session", async (arg1: { sessionId?: string } | ((res: object) => void), arg2?: (res: object) => void) => {
      const callback = typeof arg1 === "function" ? arg1 : arg2!;
      const payload = typeof arg1 === "object" && arg1 !== null ? arg1 : {};
      try {
        const targetSessionId = socket.sessionId ?? payload.sessionId;
        if (targetSessionId) {
          const existing = await prisma.liveSession.findUnique({
            where: { id: targetSessionId },
            select: { id: true, teacherId: true },
          });
          if (!existing || existing.teacherId !== socket.user.id) {
            return callback({ success: false, error: "Unauthorized" });
          }
          cancelGraceTimer(targetSessionId);
          cancelLiveTimer(targetSessionId);
          await prisma.liveSession.update({
            where: { id: targetSessionId },
            data: { status: "FINISHED", questionEndsAt: null },
          });
          io.to(`session:${targetSessionId}`).emit("session-terminated", { reason: "teacher-ended" });
        }
        callback({ success: true });
      } catch (err) {
        callback({ success: false, error: (err as Error).message });
      }
    });

    socket.on("prepare-new-session", async (callback: (res: object) => void) => {
      try {
        if (!socket.sessionId) return callback({ success: false, error: "No live session" });
        const session = await prisma.liveSession.findUnique({ where: { id: socket.sessionId }, select: { teacherId: true } });
        if (!session || session.teacherId !== socket.user.id) return callback({ success: false, error: "Unauthorized" });
        io.to(`session:${socket.sessionId}`).emit("session-replaced");
        callback({ success: true });
      } catch (err) {
        callback({ success: false, error: (err as Error).message });
      }
    });

    socket.on("leave-live-session", async (callback: (res: object) => void) => {
      try {
        if (!socket.sessionId) return callback({ success: false, error: "No live session" });
        const session = await prisma.liveSession.findUnique({
          where: { id: socket.sessionId },
          include: { quiz: { include: { questions: { orderBy: { order: "asc" } } } } },
        });
        if (!session) return callback({ success: false, error: "Session not found" });
        if (session.status === "IN_PROGRESS") {
          await createAttemptsForSession(session.id, session.quizId, session.quiz.questions, session.startedAt, socket.user.id);
        }
        await prisma.liveParticipant.updateMany({
          where: { sessionId: session.id, studentId: socket.user.id },
          data: { online: false, leftAt: new Date() },
        });
        socket.leave(`session:${session.id}`);
        callback({ success: true });
      } catch (err) {
        callback({ success: false, error: (err as Error).message });
      }
    });

    // ── Implicit disconnect ────────────────────────────────────────────
    socket.on("disconnect", () => {
      logger.info({ userId: socket.user.id }, "Socket disconnected");
      handleLeave(socket, io).catch((err) =>
        logger.error({ err, userId: socket.user.id }, "Error in disconnect handler")
      );
    });
  });
}

// ── Presence & lifecycle helpers ───────────────────────────────────────────

async function handleLeave(socket: AuthenticatedSocket, io: Server): Promise<void> {
  if (!socket.sessionId) return;

  if (socket.user.role === "TEACHER") {
    // Only start a new grace timer if one isn't already running
    if (!teacherGraceTimers.has(socket.sessionId)) {
      io.to(`session:${socket.sessionId}`).emit("teacher-status", { online: false });

      const sessionId = socket.sessionId;
      const timer = setTimeout(() => {
        teacherGraceTimers.delete(sessionId);
        terminateSessionByTimeout(sessionId, io).catch((err) =>
          logger.error({ err, sessionId }, "Error in teacher timeout termination")
        );
      }, TEACHER_GRACE_MS);
      teacherGraceTimers.set(socket.sessionId, timer);
    }
  } else {
    // Mark student offline and notify teacher
    try {
      const session = await prisma.liveSession.findUnique({ where: { id: socket.sessionId } });
      if (!session) return;

      const participant = await prisma.liveParticipant.findUnique({
        where: { sessionId_studentId: { sessionId: socket.sessionId, studentId: socket.user.id } },
      });
      if (!participant) return;

      await prisma.liveParticipant.update({
        where: { sessionId_studentId: { sessionId: socket.sessionId, studentId: socket.user.id } },
        data: { online: false, leftAt: new Date() },
      });

      socket.to(`session:${socket.sessionId}`).emit("participant-update", {
        studentId: socket.user.id,
        name: participant.name,
        online: false,
      });
    } catch (err) {
      logger.error({ err, userId: socket.user.id }, "Error updating participant on leave");
    }
  }
}

function cancelGraceTimer(sessionId: string): void {
  const timer = teacherGraceTimers.get(sessionId);
  if (timer) {
    clearTimeout(timer);
    teacherGraceTimers.delete(sessionId);
  }
}

// ── Live question timers ───────────────────────────────────────────────────

interface SessionQuizTimer {
  timerType: string;
  timerSeconds: number | null;
}

/** Deadline for the current question; null means the teacher advances manually. */
function computeQuestionEnd(quiz: SessionQuizTimer, sessionStartedAt: Date | null): Date | null {
  if (!quiz.timerSeconds || quiz.timerSeconds <= 0 || quiz.timerType === "NONE") return null;
  if (quiz.timerType === "PER_QUIZ" && sessionStartedAt) {
    return new Date(sessionStartedAt.getTime() + quiz.timerSeconds * 1000);
  }
  return new Date(Date.now() + quiz.timerSeconds * 1000);
}

function cancelLiveTimer(sessionId: string): void {
  const timer = liveQuestionTimers.get(sessionId);
  if (timer) {
    clearTimeout(timer);
    liveQuestionTimers.delete(sessionId);
  }
}

function scheduleLiveTimer(io: Server, sessionId: string, endsAt: Date | null): void {
  cancelLiveTimer(sessionId);
  if (!endsAt) return;

  const delay = Math.max(0, endsAt.getTime() - Date.now());
  const timer = setTimeout(() => {
    liveQuestionTimers.delete(sessionId);
    advanceLiveSession(io, sessionId, true).catch((err) =>
      logger.error({ err, sessionId }, "Error auto-advancing live session"),
    );
  }, delay);
  liveQuestionTimers.set(sessionId, timer);
}

/** Re-arm a timer after a reconnect or process restart using the stored deadline. */
async function ensureLiveTimer(io: Server, sessionId: string): Promise<void> {
  const session = await prisma.liveSession.findUnique({
    where: { id: sessionId },
    select: { status: true, questionEndsAt: true },
  });
  if (!session || session.status !== "IN_PROGRESS") {
    cancelLiveTimer(sessionId);
    return;
  }
  scheduleLiveTimer(io, sessionId, session.questionEndsAt);
}

interface AdvanceResult {
  finished: boolean;
  results?: LiveResultInternal[];
  endsAt?: string | null;
  error?: string;
}

async function finalizeLiveSession(
  io: Server,
  session: {
    id: string;
    quizId: string;
    startedAt: Date | null;
    quiz: { questions: Question[] };
  },
): Promise<LiveResultInternal[]> {
  cancelLiveTimer(session.id);
  const claimed = await prisma.liveSession.updateMany({
    where: { id: session.id, status: "IN_PROGRESS" },
    data: { status: "FINISHED", questionEndsAt: null },
  });
  if (claimed.count === 0) return [];

  const results = await createAttemptsForSession(
    session.id,
    session.quizId,
    session.quiz.questions,
    session.startedAt,
  );
  io.to(`session:${session.id}`).emit("session-finished", { results });
  return results;
}

/**
 * Shared by the teacher's Next button and the automatic server timer.
 * Advances one question, or finalizes the session when the last one ends.
 */
async function advanceLiveSession(
  io: Server,
  sessionId: string,
  automatic: boolean,
): Promise<AdvanceResult> {
  const session = await prisma.liveSession.findUnique({
    where: { id: sessionId },
    include: { quiz: { include: { questions: { orderBy: { order: "asc" } } } } },
  });
  if (!session) return { finished: true, error: "Session not found" };
  if (session.status !== "IN_PROGRESS") {
    cancelLiveTimer(sessionId);
    return { finished: true };
  }

  const questions = session.quiz.questions;
  const nextIndex = session.currentQuestion + 1;

  // A per-quiz deadline ends the whole session, not just the current question.
  if (session.quiz.timerType === "PER_QUIZ" && session.questionEndsAt && session.questionEndsAt.getTime() <= Date.now()) {
    const results = await finalizeLiveSession(io, session);
    return { finished: true, results };
  }

  if (nextIndex >= questions.length) {
    const results = await finalizeLiveSession(io, session);
    return { finished: true, results };
  }

  const startedAt = new Date();
  const endsAt = computeQuestionEnd(session.quiz, session.startedAt);
  if (
    automatic &&
    session.quiz.timerType === "PER_QUIZ" &&
    endsAt &&
    endsAt.getTime() <= Date.now()
  ) {
    const results = await finalizeLiveSession(io, session);
    return { finished: true, results };
  }

  await prisma.liveSession.update({
    where: { id: session.id },
    data: { currentQuestion: nextIndex, questionStartedAt: startedAt, questionEndsAt: endsAt },
  });

  io.to(`session:${session.id}`).emit("question", {
    index: nextIndex,
    total: questions.length,
    question: sanitizeQuestion(questions[nextIndex]),
    endsAt: endsAt?.toISOString() ?? null,
    automatic,
  });

  scheduleLiveTimer(io, session.id, endsAt);
  return { finished: false, endsAt: endsAt?.toISOString() ?? null };
}

async function terminateSessionByTimeout(sessionId: string, io: Server): Promise<void> {
  try {
    const session = await prisma.liveSession.findUnique({
      where: { id: sessionId },
      include: { quiz: { include: { questions: { orderBy: { order: "asc" } } } } },
    });
    if (!session || session.status === "FINISHED") return;

    if (session.status === "IN_PROGRESS") {
      await finalizeLiveSession(io, session);
    } else {
      await prisma.liveSession.update({ where: { id: sessionId }, data: { status: "FINISHED", questionEndsAt: null } });
      cancelLiveTimer(sessionId);
      io.to(`session:${sessionId}`).emit("session-terminated", { reason: "teacher-timeout" });
    }
    logger.info({ sessionId }, "Session terminated due to teacher timeout");
  } catch (err) {
    logger.error({ err, sessionId }, "Failed to terminate session by timeout");
  }
}

async function buildSnapshot(sessionId: string): Promise<SessionSnapshot> {
  const session = await prisma.liveSession.findUnique({
    where: { id: sessionId },
    include: {
      quiz: { include: { questions: { orderBy: { order: "asc" } } } },
      participants: { select: { studentId: true, name: true, online: true, admitted: true } },
    },
  });
  if (!session) throw new Error("Session not found");

  const questions = session.quiz.questions;
  const isInProgress = session.status === "IN_PROGRESS";
  const isFinished = session.status === "FINISHED";

  const currentQuestion =
    isInProgress && session.currentQuestion < questions.length
      ? sanitizeQuestion(questions[session.currentQuestion])
      : null;

  const currentAnswers: LiveAnswerEntry[] =
    isInProgress && questions[session.currentQuestion]
      ? (
          await prisma.liveAnswer.findMany({
            where: { sessionId, questionId: questions[session.currentQuestion].id },
          })
        ).map((a) => ({
          studentId: a.studentId,
          questionId: a.questionId,
          selectedOption:
            typeof a.selectedOption === "number"
              ? a.selectedOption
              : null,
          textAnswer: a.textAnswer,
          isCorrect: a.isCorrect,
        }))
      : [];

  let sessionResults: LiveResultInternal[] = [];
  if (isFinished) {
    const attempts = await prisma.attempt.findMany({
      where: { liveSessionId: sessionId, isLive: true },
      include: { student: { select: { id: true, name: true } } },
    });
    sessionResults = attempts
      .map((a) => ({
        studentId: a.studentId,
        studentName: a.student.name,
        score: a.score,
        totalPoints: a.totalPoints,
        percentage: Math.round(a.percentage * 100) / 100,
        attemptId: a.id,
      }))
      .sort((a, b) => b.score - a.score || a.studentName.localeCompare(b.studentName));
  }

  return {
    session: {
      id: session.id,
      quizId: session.quizId,
      teacherId: session.teacherId,
      joinCode: session.joinCode,
      status: session.status,
      currentQuestion: session.currentQuestion,
      showResults: session.showResults,
      showLeaderboard: session.showLeaderboard,
      requireAdmission: session.requireAdmission,
      questionStartedAt: session.questionStartedAt?.toISOString() ?? null,
      questionEndsAt: session.questionEndsAt?.toISOString() ?? null,
      quiz: { id: session.quiz.id, title: session.quiz.title },
    },
    currentQuestion,
    questionIndex: session.currentQuestion,
    totalQuestions: questions.length,
    participants: session.participants,
    answers: currentAnswers,
    sessionFinished: isFinished,
    sessionResults,
    teacherOnline: !teacherGraceTimers.has(sessionId),
    questionEndsAt: session.questionEndsAt?.toISOString() ?? null,
  };
}

// ── Utility helpers ────────────────────────────────────────────────────────

function generateJoinCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function sanitizeQuestion(question: Question) {
  const options = question.options as Array<{ text: string; isCorrect: boolean; imageUrl?: string | null }> | null;
  return {
    id: question.id,
    type: question.type,
    text: question.text,
    imageUrl: question.imageUrl,
    options: options?.map((o) => ({ text: o.text, ...(o.imageUrl ? { imageUrl: o.imageUrl } : {}) })),
    points: question.points,
  };
}

async function createAttemptsForSession(
  sessionId: string,
  quizId: string,
  questions: Question[],
  sessionStartedAt: Date | null = null,
  onlyStudentId?: string,
): Promise<LiveResultInternal[]> {
  const liveAnswers = await prisma.liveAnswer.findMany({
    where: { sessionId, ...(onlyStudentId ? { studentId: onlyStudentId } : {}) },
  });

  const answersByStudent = new Map<string, typeof liveAnswers>();
  for (const ans of liveAnswers) {
    if (!answersByStudent.has(ans.studentId)) answersByStudent.set(ans.studentId, []);
    answersByStudent.get(ans.studentId)!.push(ans);
  }

  if (answersByStudent.size === 0) {
    // A student who explicitly leaves still gets a recorded attempt, even
    // when they submitted no answers.
    if (onlyStudentId) answersByStudent.set(onlyStudentId, []);
    else return [];
  }

  const totalPoints = questions.reduce((sum, q) => sum + q.points, 0);

  const results = (await Promise.all(
    Array.from(answersByStudent.entries()).map(async ([studentId, studentAnswers]) => {
      const existingAttempt = await prisma.attempt.findFirst({
        where: { liveSessionId: sessionId, studentId, isLive: true },
        select: { id: true },
      });
      if (existingAttempt) return null;
      let score = 0;
      const answerData = questions.map((q) => {
        const ans = studentAnswers.find((a) => a.questionId === q.id);
        let selectedOption: number | number[] | null =
          typeof ans?.selectedOption === "number" ? ans.selectedOption : null;
        if (q.type === "MULTI_SELECT" && ans?.textAnswer) {
          try {
            const decoded = JSON.parse(ans.textAnswer);
            if (Array.isArray(decoded) && decoded.every((value) => typeof value === "number")) {
              selectedOption = decoded;
            }
          } catch {
            // Keep the stored primary option if legacy data is not encoded JSON.
          }
        }
        const isAnswered =
          !!ans &&
          (selectedOption != null ||
            (typeof ans.textAnswer === "string" && ans.textAnswer.trim().length > 0));
        const isCorrect = ans?.isCorrect ?? false;
        const points = isCorrect ? q.points : 0;
        score += points;
        const answerSelectedOption = Array.isArray(selectedOption)
          ? selectedOption[0] ?? null
          : selectedOption;

        return {
          questionId: q.id,
          selectedOption: answerSelectedOption,
          textAnswer:
            q.type === "MULTI_SELECT" && Array.isArray(selectedOption)
              ? JSON.stringify(selectedOption)
              : ans?.textAnswer ?? null,
          isAnswered,
          isCorrect,
          points,
        };
      });

      const percentage = totalPoints > 0 ? (score / totalPoints) * 100 : 0;
      const completedAt = new Date();
      const timeTaken = sessionStartedAt
        ? Math.floor((completedAt.getTime() - sessionStartedAt.getTime()) / 1000)
        : 0;

      const attempt = await prisma.attempt.create({
        data: {
          quizId,
          studentId,
          score,
          totalPoints,
          percentage,
          timeTaken,
          completedAt,
          isLive: true,
          liveSessionId: sessionId,
          answers: { create: answerData },
        },
        include: { student: { select: { id: true, name: true } } },
      });

      return {
        studentId,
        studentName: attempt.student.name,
        score,
        totalPoints,
        percentage: Math.round(percentage * 100) / 100,
        attemptId: attempt.id,
      };
    })
  )).filter((result): result is LiveResultInternal => result !== null);

  results.sort((a, b) => b.score - a.score || a.studentName.localeCompare(b.studentName));
  return results;
}
