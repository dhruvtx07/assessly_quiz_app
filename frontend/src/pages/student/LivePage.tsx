import { useState, useEffect, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useSocketStore, getResumeHint, clearResumeHint } from "../../stores/socketStore";
import { useAuthStore } from "../../stores/authStore";
import { api } from "../../lib/api";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Badge } from "../../components/ui/badge";
import QuestionCard from "../../components/quiz/QuestionCard";
import QuizResults from "../../components/quiz/QuizResults";
import LiveCountdown from "../../components/quiz/LiveCountdown";
import LoadingSpinner from "../../components/common/LoadingSpinner";
import ConfirmDialog from "../../components/common/ConfirmDialog";
import { Radio, AlertCircle, ClipboardList, Trophy, ArrowLeft, Medal, Award, WifiOff, LogOut } from "lucide-react";
import { cn } from "../../lib/utils";
import type { Question, Attempt } from "../../types";

interface AnswerPayload {
  questionId: string;
  selectedOption?: number | number[] | null;
  textAnswer?: string;
}

export default function StudentLivePage() {
  const [searchParams] = useSearchParams();
  const codeFromUrl = (searchParams.get("code") ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 6);
  const [joinCode, setJoinCode] = useState(codeFromUrl);
  const [error, setError] = useState("");
  const [joining, setJoining] = useState(false);
  const [answered, setAnswered] = useState(false);
  const [lastCorrect, setLastCorrect] = useState<boolean | null>(null);
  const [showCorrectness, setShowCorrectness] = useState(false);
  const [activePanel, setActivePanel] = useState<null | "myResults" | "leaderboard">(null);
  const [myAttempt, setMyAttempt] = useState<Attempt | null>(null);
  const [loadingAttempt, setLoadingAttempt] = useState(false);
  const [pendingExitTarget, setPendingExitTarget] = useState<string | null>(null);
  const pendingExitRef = useRef<string | null>(null);
  const bypassNavigationRef = useRef(false);
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);

  const {
    connect,
    joinSession,
    resumeSession,
    tryResume,
    submitLiveAnswer,
    leaveLiveSession,
    leaveSession,
    disconnect,
    session,
    currentQuestion,
    questionIndex,
    totalQuestions,
    questionEndsAt,
    reset,
    resuming,
    reconnecting,
    sessionFinished,
    sessionResults,
    sessionState,
    teacherOnline,
    admitted,
    removedByTeacher,
    teacherEnded,
  } = useSocketStore();

  const resumeAttemptedRef = useRef(false);
  const connected = useSocketStore((s) => s.connected);

  // Connect on mount; on unmount close transport without clearing localStorage
  // so a browser refresh preserves the student's liveSessionHint.
  useEffect(() => {
    const hint = getResumeHint();
    if (hint?.role !== "STUDENT") {
      reset();
    }
    connect();
    return () => disconnect();
  }, [connect, reset, disconnect]);

  // Wait until both the socket is connected and auth user is hydrated before resuming.
  useEffect(() => {
    if (!connected || !user?.id || resumeAttemptedRef.current) return;
    resumeAttemptedRef.current = true;
    const hint = getResumeHint();
    if (hint?.role === "STUDENT") {
      void tryResume().then((res) => {
        if (!res.success || useSocketStore.getState().sessionFinished) {
          clearResumeHint();
          reset();
        }
      });
    }
  }, [connected, user?.id, tryResume, reset]);

  const handleJoin = async () => {
    if (joining) return;
    setError("");
    setJoining(true);
    try {
      const res = await joinSession(joinCode.toUpperCase());
      if (!res.success) setError(res.error ?? "Failed to join session");
    } finally {
      setJoining(false);
    }
  };

  const handleAnswer = async (answer: AnswerPayload) => {
    const res = await submitLiveAnswer(
      answer.questionId,
      typeof answer.selectedOption === "number" || Array.isArray(answer.selectedOption)
        ? answer.selectedOption
        : null,
      answer.textAnswer ?? null,
    );
    if (res.success) {
      setAnswered(true);
      // The server only includes isCorrect when the quiz reveals answers during
      // the attempt; otherwise don't pretend the answer was wrong.
      if (res.isCorrect !== undefined) {
        setLastCorrect(res.isCorrect);
        setShowCorrectness(true);
      } else {
        setLastCorrect(null);
        setShowCorrectness(false);
      }
    }
  };

  useEffect(() => {
    setAnswered(false);
    setLastCorrect(null);
    setShowCorrectness(false);
  }, [questionIndex]);

  useEffect(() => {
    if (!teacherEnded) return;
    const timeout = window.setTimeout(() => reset(), 8000);
    return () => window.clearTimeout(timeout);
  }, [teacherEnded, reset]);

  // A completed session must not remain mounted forever when the teacher
  // starts another session or leaves the old room open. Give students a short
  // results grace period, then return them to the join screen automatically.
  useEffect(() => {
    if (!sessionFinished || activePanel) return;
    const timeout = window.setTimeout(() => reset(), 15000);
    return () => window.clearTimeout(timeout);
  }, [sessionFinished, activePanel, reset]);

  // While waiting for the teacher to start (or admit), periodically sync the
  // session snapshot so a missed socket broadcast never leaves the student stuck.
  useEffect(() => {
    if (!session?.id || currentQuestion || sessionFinished) return;
    const intervalId = window.setInterval(() => {
      void resumeSession(session.id, { silent: true });
    }, 5000);
    return () => window.clearInterval(intervalId);
  }, [session?.id, currentQuestion, sessionFinished, resumeSession]);

  useEffect(() => {
    if (!session || sessionFinished) return;
    const originalPushState = window.history.pushState.bind(window.history);
    const originalReplaceState = window.history.replaceState.bind(window.history);
    const currentLocation = window.location.href;
    const targetPath = (value: string | URL) => {
      const url = new URL(String(value), window.location.href);
      return `${url.pathname}${url.search}${url.hash}`;
    };
    const guard = (target: string, commit: () => void) => {
      if (bypassNavigationRef.current) return commit();
      if (pendingExitRef.current) return;
      pendingExitRef.current = target;
      setPendingExitTarget(target);
    };
    window.history.pushState = ((state: unknown, unused: string, url?: string | URL | null) => {
      if (!url) return originalPushState(state, unused, url);
      guard(targetPath(url), () => originalPushState(state, unused, url));
    }) as typeof window.history.pushState;
    window.history.replaceState = ((state: unknown, unused: string, url?: string | URL | null) => {
      if (!url) return originalReplaceState(state, unused, url);
      guard(targetPath(url), () => originalReplaceState(state, unused, url));
    }) as typeof window.history.replaceState;
    const onPopState = () => {
      const target = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      originalPushState(window.history.state, "", currentLocation);
      if (!pendingExitRef.current) {
        pendingExitRef.current = target;
        setPendingExitTarget(target);
      }
    };
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "Your live quiz progress will be submitted if you leave.";
    };
    window.addEventListener("popstate", onPopState);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.history.pushState = originalPushState;
      window.history.replaceState = originalReplaceState;
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [session, sessionFinished]);

  const confirmLeave = async () => {
    const target = pendingExitRef.current;
    pendingExitRef.current = null;
    setPendingExitTarget(null);
    const result = await leaveLiveSession();
    if (!result.success) {
      setError(result.error ?? "Unable to submit the live attempt");
      return;
    }
    bypassNavigationRef.current = true;
    reset();
    if (target && target !== window.location.pathname) navigate(target);
    window.setTimeout(() => { bypassNavigationRef.current = false; }, 0);
  };

  if (resuming) {
    return (
      <div className="flex min-h-[70vh] items-center justify-center">
        <div className="text-center space-y-3">
          <div className="h-8 w-8 mx-auto rounded-full border-4 border-primary border-t-transparent animate-spin" />
          <p className="text-sm text-muted-foreground">Resuming session…</p>
        </div>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="flex min-h-[70vh] items-center justify-center">
        <div className="w-full max-w-sm space-y-6 animate-slide-up">
          <div className="text-center">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/20 text-primary">
              <Radio className="h-7 w-7" />
            </div>
            <h1 className="font-display text-2xl font-bold">Join Live Quiz</h1>
            <p className="text-muted-foreground mt-1.5">Enter the 6-character code from your teacher</p>
          </div>

          <form
            className="rounded-2xl border border-border bg-card p-6 space-y-4 shadow-xl shadow-black/20"
            onSubmit={(event) => {
              event.preventDefault();
              if (joinCode.length === 6 && !reconnecting) void handleJoin();
            }}
          >
            {removedByTeacher && (
              <div className="flex items-start gap-2.5 rounded-lg bg-destructive/10 border border-destructive/20 p-3 text-sm text-destructive">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                Your request to join was declined or you were removed from the session by the teacher.
              </div>
            )}
            {error && (
              <div className="flex items-start gap-2.5 rounded-lg bg-destructive/10 border border-destructive/20 p-3 text-sm text-destructive">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                {error}
              </div>
            )}
            <Input
              placeholder="ABC123"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6))}
              maxLength={6}
              className="text-center text-2xl tracking-[0.4em] font-mono font-bold h-14"
            />
            <Button
              className="w-full"
              size="lg"
              onClick={handleJoin}
              disabled={joinCode.length !== 6 || reconnecting || joining}
            >
              {joining ? "Joining…" : reconnecting ? "Reconnecting…" : "Join Session"}
            </Button>
          </form>
        </div>
      </div>
    );
  }

  if (!admitted) {
    return (
      <div className="flex min-h-[70vh] items-center justify-center">
        <div className="w-full max-w-md rounded-2xl border border-border bg-card p-8 text-center space-y-4 animate-slide-up">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-500/15 text-amber-400">
            <Radio className="h-6 w-6 animate-pulse" />
          </div>
          <h2 className="font-display text-xl font-bold">Waiting Room</h2>
          <p className="text-sm text-muted-foreground">
            You joined <strong>{session.quiz?.title}</strong>. Waiting for your teacher to admit you…
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              // Notify the server before clearing local state so the waiting
              // participant is marked offline immediately.
              useSocketStore.getState().leaveSession();
              reset();
            }}
          >
            Leave Waiting Room
          </Button>
        </div>
      </div>
    );
  }

  if (!currentQuestion) {
    // Quiz is finished - show waiting screen with teacher-enabled actions
    if (sessionFinished) {
      const myResult = sessionResults.find((r) => r.studentId === user?.id);

      // ── Inline: My Results panel ──────────────────────────────────────
      if (activePanel === "myResults") {
        return (
          <div className="mx-auto max-w-2xl space-y-4 animate-slide-up">
            <Button
              variant="ghost"
              size="sm"
              className="gap-1.5 -ml-1"
              onClick={() => setActivePanel(null)}
            >
              <ArrowLeft className="h-4 w-4" /> Back to session
            </Button>
            {loadingAttempt || !myAttempt ? (
              <LoadingSpinner className="mt-16" />
            ) : (
              <QuizResults attempt={myAttempt} showActions={false} />
            )}
          </div>
        );
      }

      // ── Inline: Session Leaderboard panel ─────────────────────────────
      if (activePanel === "leaderboard") {
        return (
          <div className="mx-auto max-w-2xl space-y-5 animate-slide-up">
            <Button
              variant="ghost"
              size="sm"
              className="gap-1.5 -ml-1"
              onClick={() => setActivePanel(null)}
            >
              <ArrowLeft className="h-4 w-4" /> Back to session
            </Button>
            <div>
              <div className="flex items-center gap-2 mb-1">
                <Trophy className="h-4 w-4 text-primary" />
                <span className="text-xs font-display font-semibold uppercase tracking-wider text-primary">
                  Session Rankings
                </span>
              </div>
              <h2 className="font-display text-xl font-bold">Leaderboard</h2>
            </div>
            <div className="space-y-2">
              {sessionResults.map((r, i) => {
                const isMe = r.studentId === user?.id;
                const rankIcons = [
                  <Trophy key="1" className="h-5 w-5 text-yellow-400" />,
                  <Medal key="2" className="h-5 w-5 text-slate-300" />,
                  <Award key="3" className="h-5 w-5 text-amber-600" />,
                ];
                return (
                  <div
                    key={r.studentId}
                    className={cn(
                      "flex items-center gap-4 rounded-xl border p-4",
                      i === 0 && "border-yellow-400/30 bg-yellow-400/5",
                      i === 1 && "border-slate-300/30 bg-slate-300/5",
                      i === 2 && "border-amber-600/30 bg-amber-600/5",
                      i > 2 && !isMe && "border-border bg-card",
                      i > 2 && isMe && "border-primary/30 bg-primary/5"
                    )}
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center">
                      {i < 3 ? rankIcons[i] : (
                        <span className="font-display text-base font-bold text-muted-foreground">#{i + 1}</span>
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="font-medium text-foreground truncate">{r.studentName}</p>
                        {isMe && <Badge variant="default" className="text-xs">You</Badge>}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-sm text-muted-foreground">{r.score}/{r.totalPoints} pts</span>
                      <Badge variant={r.percentage >= 70 ? "success" : r.percentage >= 40 ? "secondary" : "destructive"}>
                        {Math.round(r.percentage)}%
                      </Badge>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      }

      // ── Default: session-end action screen ────────────────────────────
      return (
        <div className="flex min-h-[70vh] flex-col items-center justify-center gap-5 animate-fade-in">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/15 text-primary">
            {teacherEnded ? <AlertCircle className="h-7 w-7" /> : <div className="h-10 w-10 rounded-full border-4 border-primary border-t-transparent animate-spin" />}
          </div>
          <div className="text-center">
            <p className="font-display text-xl font-bold">{teacherEnded ? "Session ended by teacher" : "Quiz Complete!"}</p>
            <p className="text-muted-foreground text-sm mt-1">
              {teacherEnded
                ? "The teacher ended this live session. Your progress has been saved."
                : "Waiting for teacher action…"}
            </p>
          </div>
          <Badge variant="secondary" className="text-base px-4 py-2">
            {session.quiz?.title}
          </Badge>
          <div className="flex flex-col gap-3 w-full max-w-xs">
            {teacherEnded && (
              <Button className="w-full gap-2" onClick={() => reset()}>
                <LogOut className="h-4 w-4" /> Back to live quiz
              </Button>
            )}
            {sessionState.showResults && myResult && (
              <Button
                className="w-full gap-2"
                onClick={async () => {
                  setLoadingAttempt(true);
                  setActivePanel("myResults");
                  try {
                    const data = await api.get<Attempt>(`/attempts/${myResult.attemptId}`);
                    setMyAttempt(data);
                  } finally {
                    setLoadingAttempt(false);
                  }
                }}
              >
                <ClipboardList className="h-4 w-4" /> View My Results
              </Button>
            )}
            {sessionState.showLeaderboard && sessionResults.length > 0 && (
              <Button
                variant="outline"
                className="w-full gap-2"
                onClick={() => setActivePanel("leaderboard")}
              >
                <Trophy className="h-4 w-4" /> View Leaderboard
              </Button>
            )}
          </div>
        </div>
      );
    }

    return (
      <div className="flex min-h-[70vh] flex-col items-center justify-center gap-5 animate-fade-in">
        {teacherOnline ? (
          <>
            <div className="h-10 w-10 rounded-full border-4 border-primary border-t-transparent animate-spin" />
            <div className="text-center">
              <p className="font-display text-xl font-bold">Waiting for the teacher…</p>
              <p className="text-muted-foreground text-sm mt-1">The session will start soon</p>
            </div>
          </>
        ) : (
          <>
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
              <WifiOff className="h-7 w-7" />
            </div>
            <div className="text-center">
              <p className="font-display text-xl font-bold">Teacher is temporarily away</p>
              <p className="text-muted-foreground text-sm mt-1">
                The session is still active. Please wait - it will resume shortly.
              </p>
            </div>
          </>
        )}
        <Badge variant="secondary" className="text-base px-4 py-2">
          {session.quiz?.title}
        </Badge>
        <Button
          variant="outline"
          size="sm"
          className="gap-1.5"
          onClick={() => {
            bypassNavigationRef.current = true;
            leaveSession();
            reset();
            window.setTimeout(() => { bypassNavigationRef.current = false; }, 0);
          }}
        >
          <LogOut className="h-3.5 w-3.5" /> Leave Session
        </Button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5 animate-slide-up">
      <div className="flex items-center justify-between">
        <h2 className="font-display font-semibold text-foreground truncate pr-4">{session.quiz?.title}</h2>
        <Badge variant="default" className="shrink-0">
          <Radio className="h-3 w-3 mr-1 animate-pulse" /> Live
        </Badge>
      </div>

      <LiveCountdown endsAt={questionEndsAt} label="Time left" />

      <QuestionCard
        key={currentQuestion.id}
        question={currentQuestion as unknown as Question}
        index={questionIndex}
        total={totalQuestions}
        onAnswer={handleAnswer}
        showResult={answered && showCorrectness}
        isCorrect={lastCorrect ?? false}
        disabled={answered}
      />

      <Button
        variant="outline"
        className="w-full gap-2 text-destructive hover:text-destructive"
        onClick={async () => {
          pendingExitRef.current = "/student/live";
          setPendingExitTarget("/student/live");
        }}
      >
        <LogOut className="h-4 w-4" /> Leave session and submit attempt
      </Button>

      {answered && !showCorrectness && (
        <p className="text-center text-sm text-muted-foreground animate-fade-in">
                  Answer recorded - waiting for the next question...
        </p>
      )}
      {answered && showCorrectness && (
        <p className="text-center text-sm text-muted-foreground animate-fade-in">
          Waiting for the next question…
        </p>
      )}

      <ConfirmDialog
        open={Boolean(pendingExitTarget)}
        onOpenChange={(open) => {
          if (!open) {
            pendingExitRef.current = null;
            setPendingExitTarget(null);
          }
        }}
        title="Leave live quiz and submit?"
        description="Your current live progress will be recorded as an attempt, including unanswered questions, and you will leave this session."
        confirmLabel="Submit and leave"
        onConfirm={() => void confirmLeave()}
      />
    </div>
  );
}


