import { create } from "zustand";
import { getSocket, disconnectSocket } from "../lib/socket";
import { api } from "../lib/api";
import { cache } from "../lib/cache";
import { useAuthStore } from "./authStore";
import type { LiveSession, LiveParticipant, SessionSnapshot, Question, LiveResult } from "../types";

// Resume hint (localStorage - survives new tabs, cleared on session end)
const RESUME_HINT_KEY = "liveSessionHint";
const RESUME_HINT_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours max

interface ResumeHint {
  sessionId: string;
  role: "TEACHER" | "STUDENT";
  expiresAt: number;
}

export function saveResumeHint(hint: Omit<ResumeHint, "expiresAt">): void {
  try {
    const stored: ResumeHint = { ...hint, expiresAt: Date.now() + RESUME_HINT_TTL_MS };
    localStorage.setItem(RESUME_HINT_KEY, JSON.stringify(stored));
  } catch {
    /* ignore */
  }
}

export function getResumeHint(): Omit<ResumeHint, "expiresAt"> | null {
  try {
    const raw = localStorage.getItem(RESUME_HINT_KEY);
    if (!raw) return null;
    const hint = JSON.parse(raw) as ResumeHint;
    if (Date.now() > hint.expiresAt) {
      localStorage.removeItem(RESUME_HINT_KEY);
      return null;
    }
    return { sessionId: hint.sessionId, role: hint.role };
  } catch {
    return null;
  }
}

export function clearResumeHint(): void {
  try {
    localStorage.removeItem(RESUME_HINT_KEY);
  } catch {
    /* ignore */
  }
}

// ── Local answer tracking (teacher real-time view) ─────────────────────────
interface LiveAnswerEntry {
  studentId: string;
  questionId: string;
  selectedOption?: number | number[] | null;
  textAnswer?: string | null;
  isCorrect: boolean;
}

interface SessionState {
  showResults: boolean;
  showLeaderboard: boolean;
}

// ── Store interface ────────────────────────────────────────────────────────
interface SocketState {
  connected: boolean;
  reconnecting: boolean;
  resuming: boolean;
  teacherOnline: boolean;
  session: LiveSession | null;
  currentQuestion: Question | null;
  questionIndex: number;
  totalQuestions: number;
  questionEndsAt: string | null;
  students: LiveParticipant[];
  answers: LiveAnswerEntry[];
  sessionFinished: boolean;
  sessionResults: LiveResult[];
  sessionState: SessionState;
  admitted: boolean;
  removedByTeacher: boolean;
  teacherEnded: boolean;

  connect: () => void;
  createSession: (quizId: string, requireAdmission?: boolean) => Promise<{ success: boolean; error?: string }>;
  joinSession: (joinCode: string) => Promise<{ success: boolean; error?: string }>;
  admitParticipant: (studentId: string) => void;
  removeParticipant: (studentId: string) => void;
  resumeSession: (sessionId: string, options?: { silent?: boolean }) => Promise<{ success: boolean; error?: string }>;
  tryResume: () => Promise<{ success: boolean; error?: string }>;
  startSession: () => Promise<{ success: boolean; error?: string }>;
  nextQuestion: () => Promise<{ success: boolean; finished?: boolean; results?: LiveResult[]; error?: string }>;
  submitLiveAnswer: (
    questionId: string,
    selectedOption: number | number[] | null,
    textAnswer: string | null
  ) => Promise<{ success: boolean; isCorrect?: boolean; error?: string }>;
  setSessionState: (showResults: boolean, showLeaderboard: boolean) => Promise<{ success: boolean; error?: string }>;
  endSession: () => Promise<{ success: boolean; error?: string }>;
  prepareNewSession: () => Promise<{ success: boolean; error?: string }>;
  leaveLiveSession: () => Promise<{ success: boolean; error?: string }>;
  leaveSession: () => void;
  disconnect: () => void;
  reset: () => void;
}

const INITIAL_STATE = {
  resuming: false,
  teacherOnline: true,
  sessionFinished: false,
  sessionResults: [] as LiveResult[],
  sessionState: { showResults: false, showLeaderboard: false } as SessionState,
  questionEndsAt: null as string | null,
  admitted: true,
  removedByTeacher: false,
  teacherEnded: false,
};

let authRefreshPromise: Promise<void> | null = null;
let cleanupLifecycleListeners: (() => void) | null = null;

function refreshSocketAuth(): Promise<void> {
  if (!authRefreshPromise) {
    authRefreshPromise = api
      .get("/auth/me")
      .then(() => undefined)
      .catch(() => undefined)
      .finally(() => {
        authRefreshPromise = null;
      });
  }
  return authRefreshPromise;
}

function ensureSocketConnected(timeoutMs = 15000): Promise<boolean> {
  const socket = getSocket();
  return refreshSocketAuth().then(() => connectAfterAuth(socket, timeoutMs));
}

function connectAfterAuth(socket: ReturnType<typeof getSocket>, timeoutMs: number): Promise<boolean> {
  if (!socket.connected) socket.connect();
  if (socket.connected) return Promise.resolve(true);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (connected: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      socket.off("connect", onConnect);
      socket.off("connect_error", onError);
      resolve(connected);
    };
    const onConnect = () => finish(true);
    // Socket.IO will retry transient handshake failures. Do not fail the
    // session action on the first connect_error; wait for a later connect or
    // the overall timeout.
    const onError = () => undefined;
    const timeout = window.setTimeout(() => finish(false), timeoutMs);
    socket.once("connect", onConnect);
    socket.on("connect_error", onError);
  });
}

// ── Snapshot hydration (pure, no side effects) ─────────────────────────────
function hydrateFromSnapshot(
  snapshot: SessionSnapshot,
  set: (partial: Partial<SocketState>) => void,
  prevTeacherEnded = false
): void {
  const me = useAuthStore.getState().user?.id;
  const myParticipant = me ? snapshot.participants.find((p) => p.studentId === me) : undefined;
  const terminatedWithoutResults =
    snapshot.sessionFinished && snapshot.sessionResults.length === 0;
  set({
    session: snapshot.session,
    currentQuestion: snapshot.currentQuestion,
    questionIndex: snapshot.questionIndex,
    totalQuestions: snapshot.totalQuestions,
    students: snapshot.participants,
    answers: snapshot.answers,
    sessionFinished: snapshot.sessionFinished,
    sessionResults: snapshot.sessionResults,
    teacherOnline: snapshot.teacherOnline,
    questionEndsAt: snapshot.questionEndsAt ?? snapshot.session.questionEndsAt ?? null,
    sessionState: {
      showResults: snapshot.session.showResults,
      showLeaderboard: snapshot.session.showLeaderboard,
    },
    teacherEnded: prevTeacherEnded || terminatedWithoutResults,
    ...(myParticipant ? { admitted: myParticipant.admitted ?? true } : {}),
    resuming: false,
  });
}

export const useSocketStore = create<SocketState>((set, get) => ({
  connected: false,
  reconnecting: false,
  session: null,
  currentQuestion: null,
  questionIndex: 0,
  totalQuestions: 0,
  questionEndsAt: null,
  students: [],
  answers: [],
  ...INITIAL_STATE,

  connect: () => {
    const socket = getSocket();

    // Remove stale listeners before (re-)registering
    socket.off("connect");
    socket.off("disconnect");
    socket.off("connect_error");
    socket.off("participant-update");
    socket.off("teacher-status");
    socket.off("question");
    socket.off("answer-received");
    socket.off("session-finished");
    socket.off("session-state");
    socket.off("session-terminated");
    socket.off("session-replaced");
    socket.off("participant-admitted");
    socket.off("participant-removed");

    socket.on("connect", () => {
      set({ connected: true, reconnecting: false });

      // Always re-join/sync the active session on any fresh socket connection
      // so the socket joins the session room and receives broadcasts.
      const { session, sessionFinished } = get();
      if (session?.id && !sessionFinished) {
        void get().resumeSession(session.id, { silent: true });
      }
    });

    socket.on("disconnect", () => set({ connected: false, reconnecting: true }));
    socket.on("connect_error", () => {
      set({ connected: false, reconnecting: true });
      // Refresh the httpOnly access_token cookie in case a 15m token expired
      // before Socket.IO retries the handshake.
      void refreshSocketAuth();
    });

    cleanupLifecycleListeners?.();
    const handleWakeUp = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      const { session, sessionFinished, reconnecting } = get();
      if (!session?.id || sessionFinished) return;
      if (!socket.connected) {
        set({ reconnecting: true });
        void refreshSocketAuth().then(() => {
          if (!socket.connected) socket.connect();
        });
      } else if (reconnecting) {
        void get().resumeSession(session.id, { silent: true });
      }
    };
    window.addEventListener("online", handleWakeUp);
    document.addEventListener("visibilitychange", handleWakeUp);
    cleanupLifecycleListeners = () => {
      window.removeEventListener("online", handleWakeUp);
      document.removeEventListener("visibilitychange", handleWakeUp);
    };

    // Student joined or presence changed (online/offline)
    socket.on("participant-update", ({ studentId, name, online, admitted }: LiveParticipant) => {
      set((state) => {
        const existing = state.students.find((s) => s.studentId === studentId);
        if (existing) {
          return {
            students: state.students.map((s) =>
              s.studentId === studentId ? { ...s, online, ...(admitted !== undefined ? { admitted } : {}) } : s
            ),
          };
        }
        return { students: [...state.students, { studentId, name, online, admitted: admitted ?? true }] };
      });
    });

    socket.on("participant-admitted", ({ studentId }: { studentId: string }) => {
      const me = useAuthStore.getState().user?.id;
      set((state) => ({
        admitted: me === studentId ? true : state.admitted,
        students: state.students.map((s) => (s.studentId === studentId ? { ...s, admitted: true } : s)),
      }));
    });

    socket.on("participant-removed", ({ studentId }: { studentId: string }) => {
      const me = useAuthStore.getState().user?.id;
      if (me === studentId) {
        clearResumeHint();
        set({
          session: null,
          currentQuestion: null,
          students: [],
          answers: [],
          questionIndex: 0,
          totalQuestions: 0,
          ...INITIAL_STATE,
          removedByTeacher: true,
        });
        return;
      }
      set((state) => ({
        students: state.students.filter((s) => s.studentId !== studentId),
      }));
    });

    // Teacher came back online or went away
    socket.on("teacher-status", ({ online }: { online: boolean }) => {
      set({ teacherOnline: online });
      if (online) {
        const { session, currentQuestion, sessionFinished } = get();
        const isStudent = useAuthStore.getState().user?.role !== "TEACHER";
        if (isStudent && session?.id && !currentQuestion && !sessionFinished) {
          void get().resumeSession(session.id, { silent: true });
        }
      }
    });

    socket.on("question", ({ index, total, question, endsAt }: { index: number; total: number; question: Question; endsAt?: string | null }) => {
      set({
        currentQuestion: question,
        questionIndex: index,
        totalQuestions: total,
        answers: [],
        teacherOnline: true,
        questionEndsAt: endsAt ?? null,
      });
    });

    socket.on("answer-received", (answer: LiveAnswerEntry) => {
      set((state) => ({ answers: [...state.answers, answer] }));
    });

    // Quiz questions exhausted - students wait for teacher action
    socket.on("session-finished", ({ results }: { results: LiveResult[] }) => {
      set({ sessionFinished: true, sessionResults: results, currentQuestion: null, questionEndsAt: null });
      cache.invalidate("student:dashboard");
      cache.invalidatePrefix("history:");
      // Live attempts also change the per-quiz attempt counters in the list.
      cache.invalidatePrefix("quizzes:student:");
      const quizId = get().session?.quizId;
      if (quizId) {
        cache.invalidate(`quiz:${quizId}`);
        cache.invalidate(`leaderboard:${quizId}`);
        cache.invalidate(`analytics:${quizId}`);
      }
    });

    socket.on("session-state", ({ showResults, showLeaderboard }: SessionState) => {
      set({ sessionState: { showResults, showLeaderboard } });
    });

    // Teacher terminated the session (explicit or timeout)
    socket.on("session-terminated", ({ reason }: { reason?: string } = {}) => {
      clearResumeHint();
      const isTeacher = useAuthStore.getState().user?.role === "TEACHER";
      if (!isTeacher) {
        set({ sessionFinished: true, teacherEnded: reason?.startsWith("teacher-") ?? false, currentQuestion: null, questionEndsAt: null });
      } else {
        set({ session: null, currentQuestion: null, students: [], answers: [], questionIndex: 0, totalQuestions: 0, ...INITIAL_STATE });
      }
    });

    socket.on("session-replaced", () => {
      clearResumeHint();
      set({
        session: null,
        currentQuestion: null,
        students: [],
        answers: [],
        questionIndex: 0,
        totalQuestions: 0,
        ...INITIAL_STATE,
      });
    });

    // Validate/refresh the HTTP cookie before opening the socket. This avoids
    // racing an expired access token against the API refresh flow.
    void api.get("/auth/me").finally(() => {
      if (!socket.connected) socket.connect();
    });
  },

  createSession: async (quizId: string, requireAdmission = false) => {
    if (!(await ensureSocketConnected())) return { success: false, error: "Unable to connect to the live server. Please try again." };
    return new Promise((resolve) => {
      const socket = getSocket();
      socket.emit(
        "create-session",
        { quizId, requireAdmission },
        (res: { success: boolean; snapshot?: SessionSnapshot; error?: string; sessionId?: string }) => {
          if (res.success && res.snapshot) {
            hydrateFromSnapshot(res.snapshot, set);
            saveResumeHint({ sessionId: res.snapshot.session.id, role: "TEACHER" });
            resolve({ success: true });
          } else if (res.error === "active_session_exists" && res.sessionId) {
            // Auto-resume the stale session rather than silently failing
            get().resumeSession(res.sessionId).then((result) => {
              if (result.success) {
                saveResumeHint({ sessionId: res.sessionId!, role: "TEACHER" });
              }
              resolve(result);
            });
          } else {
            resolve({ success: res.success, error: res.error });
          }
        }
      );
    });
  },

  joinSession: async (joinCode: string) => {
    if (!(await ensureSocketConnected())) return { success: false, error: "Unable to connect to the live server. Please try again." };
    return new Promise((resolve) => {
      const socket = getSocket();
      socket.emit(
        "join-session",
        { joinCode },
        (res: { success: boolean; snapshot?: SessionSnapshot; admitted?: boolean; error?: string }) => {
          if (res.success && res.snapshot) {
            hydrateFromSnapshot(res.snapshot, set);
            set({ admitted: res.admitted ?? true, removedByTeacher: false });
            saveResumeHint({ sessionId: res.snapshot.session.id, role: "STUDENT" });
          }
          resolve({ success: res.success, error: res.error });
        }
      );
    });
  },

  admitParticipant: (studentId: string) => {
    const sessionId = get().session?.id;
    if (!sessionId) return;
    set((state) => ({
      students: state.students.map((s) => (s.studentId === studentId ? { ...s, admitted: true } : s)),
    }));
    getSocket().emit("admit-participant", { sessionId, studentId });
  },

  removeParticipant: (studentId: string) => {
    const sessionId = get().session?.id;
    if (!sessionId) return;
    set((state) => ({
      students: state.students.filter((s) => s.studentId !== studentId),
    }));
    getSocket().emit("remove-participant", { sessionId, studentId });
  },

  resumeSession: (sessionId: string, options?: { silent?: boolean }) => {
    if (!options?.silent) set({ resuming: true });
    return new Promise((resolve) => {
      const socket = getSocket();
      socket.emit(
        "resume-session",
        { sessionId },
        (res: { success: boolean; snapshot?: SessionSnapshot; error?: string }) => {
          if (res.success && res.snapshot) {
            hydrateFromSnapshot(res.snapshot, set, get().teacherEnded);
          } else {
            // Clear stale hint so next page load doesn't keep retrying
            clearResumeHint();
            if (res.error === "You are no longer part of this session.") {
              set({
                session: null,
                currentQuestion: null,
                students: [],
                answers: [],
                questionIndex: 0,
                totalQuestions: 0,
                ...INITIAL_STATE,
                removedByTeacher: true,
              });
            } else {
              set({ resuming: false });
            }
          }
          resolve({ success: res.success, error: res.error });
        }
      );
    });
  },

  tryResume: () => {
    const hint = getResumeHint();
    if (!hint) return Promise.resolve({ success: false, error: "no_hint" });
    return get().resumeSession(hint.sessionId);
  },

  startSession: () => {
    return new Promise((resolve) => {
      const socket = getSocket();
      socket.emit("start-session", { sessionId: get().session?.id }, resolve);
    });
  },

  nextQuestion: () => {
    return new Promise((resolve) => {
      const socket = getSocket();
      socket.emit(
        "next-question",
        (res: { success: boolean; finished?: boolean; results?: LiveResult[]; error?: string }) => {
          if (res.success && res.finished) {
            set({ currentQuestion: null, sessionResults: res.results ?? [] });
          }
          resolve(res);
        }
      );
    });
  },

  submitLiveAnswer: (questionId: string, selectedOption: number | number[] | null, textAnswer: string | null) => {
    return new Promise((resolve) => {
      const socket = getSocket();
      socket.emit("live-answer", { questionId, selectedOption, textAnswer }, resolve);
    });
  },

  setSessionState: (showResults: boolean, showLeaderboard: boolean) => {
    // Update local state immediately so the teacher's own checkboxes reflect the change
    // (backend uses socket.to which excludes the sender, so no event comes back to teacher)
    set({ sessionState: { showResults, showLeaderboard } });
    return new Promise((resolve) => {
      const socket = getSocket();
      socket.emit("set-session-state", { showResults, showLeaderboard }, resolve);
    });
  },

  endSession: () => {
    return new Promise((resolve) => {
      const socket = getSocket();
      socket.emit("end-session", { sessionId: get().session?.id }, (res: { success: boolean; error?: string }) => {
        if (res.success) clearResumeHint();
        resolve(res);
      });
    });
  },

  prepareNewSession: () => new Promise((resolve) => {
    getSocket().emit("prepare-new-session", (res: { success: boolean; error?: string }) => resolve(res));
  }),

  leaveLiveSession: () => {
    return new Promise((resolve) => {
      getSocket().emit("leave-live-session", (res: { success: boolean; error?: string }) => resolve(res));
    });
  },

  // Signal leave intent then close transport - does NOT reset session state
  leaveSession: () => {
    cleanupLifecycleListeners?.();
    cleanupLifecycleListeners = null;
    const { session, connected } = get();
    if (session && connected) {
      try {
        getSocket().emit("leave-session");
      } catch {
        /* ignore if socket already closing */
      }
    }
    disconnectSocket();
    set({ connected: false, reconnecting: false });
  },

  // Close transport only (no state reset, no signal - used internally)
  disconnect: () => {
    cleanupLifecycleListeners?.();
    cleanupLifecycleListeners = null;
    disconnectSocket();
    set({ connected: false, reconnecting: false });
  },

  reset: () => {
    cleanupLifecycleListeners?.();
    cleanupLifecycleListeners = null;
    clearResumeHint();
    disconnectSocket();
    set({
      connected: false,
      reconnecting: false,
      session: null,
      currentQuestion: null,
      questionIndex: 0,
      totalQuestions: 0,
      students: [],
      answers: [],
      ...INITIAL_STATE,
    });
  },
}));
