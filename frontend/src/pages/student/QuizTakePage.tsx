import { useState, useEffect, useCallback, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { api } from "../../lib/api";
import { cache } from "../../lib/cache";
import QuestionCard from "../../components/quiz/QuestionCard";
import QuizResults from "../../components/quiz/QuizResults";
import Timer from "../../components/quiz/Timer";
import LoadingSpinner from "../../components/common/LoadingSpinner";
import ConfirmDialog from "../../components/common/ConfirmDialog";
import { Button } from "../../components/ui/button";
import { Progress } from "../../components/ui/progress";
import { toast } from "../../hooks/useToast";
import { registerActiveAttemptSubmitter } from "../../lib/activeAttempt";
import { ShieldAlert, Maximize2 } from "lucide-react";
import type { Attempt, AnswerReveal, Question, Quiz, TimerType } from "../../types";

interface AttemptData {
  quiz: Pick<Quiz, "id" | "title"> & {
    timerType: TimerType;
    timerSeconds?: number | null;
    revealAnswers?: AnswerReveal;
    antiCheat?: boolean;
  };
  questions: Question[];
  attempt: { id: string; startedAt?: string; expiresAt?: string | null };
}

interface AnswerPayload {
  questionId: string;
  selectedOption?: number | number[] | null;
  textAnswer?: string | null;
  imageUrl?: string | null;
  timeTaken?: number;
}

type AnswerMap = Record<string, AnswerPayload>;

function isAnswerCorrect(question: Question, answer?: AnswerPayload): boolean {
  if (!answer) return false;
  if (typeof answer.selectedOption === "number" && question.options) {
    return Boolean(question.options[answer.selectedOption]?.isCorrect);
  }
  if (Array.isArray(answer.selectedOption) && question.options) {
    const correct = question.options.map((option, index) => option.isCorrect ? index : -1).filter((index) => index >= 0);
    const chosen = [...answer.selectedOption].sort((a, b) => a - b);
    return chosen.length === correct.length && chosen.every((value, index) => value === correct[index]);
  }
  if ((question.type === "FILL_BLANK" || question.type === "SHORT_ANSWER") && answer.textAnswer != null) {
    return Boolean(question.correctAnswer) && answer.textAnswer.trim().toLowerCase() === question.correctAnswer.trim().toLowerCase();
  }
  if (question.type === "NUMERIC" && answer.textAnswer != null) {
    return Math.abs(Number(answer.textAnswer) - Number(question.correctAnswer)) <= 1e-6;
  }
  return false;
}

const REVEAL_DELAY_MS = 1500;
const FINAL_FEEDBACK_DELAY_MS = 3000;

export default function QuizTakePage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [attemptData, setAttemptData] = useState<AttemptData | null>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<AnswerMap>({});
  const [showResult, setShowResult] = useState(false);
  const [finalAnswerPending, setFinalAnswerPending] = useState(false);
  const [lastCorrect, setLastCorrect] = useState<boolean | null>(null);
  const [result, setResult] = useState<Attempt | null>(null);
  const [loading, setLoading] = useState(true);
  const [fullscreenStartRequired, setFullscreenStartRequired] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const hasSubmitted = useRef(false);
  const startRequestedRef = useRef(false);
  const pausedMsRef = useRef(0);
  const pauseStartedAtRef = useRef<number | null>(null);
  const fullscreenPauseStartedAtRef = useRef<number | null>(null);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const finalAnswersRef = useRef<AnswerMap | null>(null);
  const bypassNavigationRef = useRef(false);
  const questionEnteredAtRef = useRef<number>(Date.now());
  const timeByQuestionRef = useRef<Record<string, number>>({});
  const questionTimeLeftRef = useRef<Record<string, number>>({});
  const [proctorWarnings, setProctorWarnings] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(Boolean(document.fullscreenElement));
  const [pendingExitTarget, setPendingExitTarget] = useState<string | null>(null);
  const pendingExitRef = useRef<string | null>(null);
  const pendingProctorEventsRef = useRef<Set<Promise<unknown>>>(new Set());

  const startAttempt = useCallback(async () => {
    if (!id || startRequestedRef.current) return;
    startRequestedRef.current = true;
    setLoading(true);
    try {
      const data = await api.post<AttemptData>(`/quizzes/${id}/start`);
      setAttemptData(data);
      try {
        const saved = localStorage.getItem(`quiz-progress:${data.attempt.id}`);
        if (saved) {
          const parsed = JSON.parse(saved) as { answers?: AnswerMap; currentIndex?: number };
          if (parsed.answers && typeof parsed.answers === "object") setAnswers(parsed.answers);
          if (typeof parsed.currentIndex === "number") {
            setCurrentIndex(Math.max(0, Math.min(parsed.currentIndex, data.questions.length - 1)));
          }
        }
      } catch {
        // Ignore malformed or unavailable browser storage.
      }
      setFullscreenStartRequired(false);
    } catch (err) {
      startRequestedRef.current = false;
      toast.error("Failed to start quiz", (err as Error).message);
      navigate("/student/quizzes");
    } finally {
      setLoading(false);
    }
  }, [id, navigate]);

  useEffect(() => {
    let cancelled = false;
    if (!id) return;
    (async () => {
      try {
        // Read the quiz configuration before creating an attempt. Anti-cheat
        // quizzes must not create an attempt until fullscreen is active.
        const quiz = await api.get<Quiz>(`/quizzes/${id}`);
        if (cancelled) return;
        if (quiz.antiCheat && !document.fullscreenElement) {
          setFullscreenStartRequired(true);
          setLoading(false);
          return;
        }
        await startAttempt();
      } catch (err) {
        if (cancelled) return;
        toast.error("Failed to prepare quiz", (err as Error).message);
        navigate("/student/quizzes");
      }
    })();
    return () => {
      cancelled = true;
      if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    };
  }, [id, navigate, startAttempt]);

  useEffect(() => {
    if (!attemptData || result) return;
    try {
      localStorage.setItem(
        `quiz-progress:${attemptData.attempt.id}`,
        JSON.stringify({ answers, currentIndex }),
      );
    } catch {
      // Ignore unavailable browser storage.
    }
  }, [attemptData, answers, currentIndex, result]);

  useEffect(() => {
    if (!attemptData || result || hasSubmitted.current) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "Your quiz progress will be lost if you leave.";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [attemptData, result]);

  const enterFullscreenAndStart = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      }
      // The initial fullscreen request happens before the attempt listeners
      // mount, so synchronize React state explicitly after the promise resolves.
      setIsFullscreen(Boolean(document.fullscreenElement));
      await startAttempt();
    } catch {
      toast.error("Fullscreen is required", "Allow fullscreen access to start this quiz.");
    }
  }, [startAttempt]);

  const totalPausedMs = useCallback(() => {
    const feedbackPause =
      pauseStartedAtRef.current !== null ? Date.now() - pauseStartedAtRef.current : 0;
    const fullscreenPause =
      fullscreenPauseStartedAtRef.current !== null ? Date.now() - fullscreenPauseStartedAtRef.current : 0;
    return pausedMsRef.current + feedbackPause + fullscreenPause;
  }, []);

  // Record time spent on the current question before switching
  const flushQuestionTime = useCallback(() => {
    if (!attemptData) return;
    const q = attemptData.questions[currentIndex];
    if (!q) return;
    const elapsed = Math.max(0, Math.round((Date.now() - questionEnteredAtRef.current) / 1000));
    timeByQuestionRef.current[q.id] = (timeByQuestionRef.current[q.id] ?? 0) + elapsed;
    questionEnteredAtRef.current = Date.now();
  }, [attemptData, currentIndex]);

  useEffect(() => {
    questionEnteredAtRef.current = Date.now();
    if (attemptData) {
      const question = attemptData.questions[currentIndex];
      if (question && attemptData.quiz.timerType === "PER_QUESTION" && questionTimeLeftRef.current[question.id] == null) {
        questionTimeLeftRef.current[question.id] = attemptData.quiz.timerSeconds ?? 0;
      }
    }
  }, [attemptData, currentIndex]);

  // Anti-cheat proctoring listeners
  useEffect(() => {
    if (!attemptData?.quiz.antiCheat || result) return;
    const attemptId = attemptData.attempt.id;
    setIsFullscreen(Boolean(document.fullscreenElement));

    const sendEvent = (type: "TAB_SWITCH" | "FULLSCREEN_EXIT" | "COPY_PASTE") => {
      setProctorWarnings((w) => w + 1);
      // Keep the request alive until submission so the final proctor event is
      // not lost when a student submits immediately after returning to the
      // quiz. The backend counters are atomic as well, so concurrent events
      // cannot overwrite one another.
      const request = api.post(`/attempts/${attemptId}/proctor-event`, { type }).catch(() => undefined);
      pendingProctorEventsRef.current.add(request);
      void request.finally(() => pendingProctorEventsRef.current.delete(request));
    };

    const onVis = () => {
      if (document.hidden) {
        sendEvent("TAB_SWITCH");
        toast.error("Tab switch detected", "This activity is being monitored.");
      }
    };
    const onFs = () => {
      const fs = Boolean(document.fullscreenElement);
      if (fs) {
        if (fullscreenPauseStartedAtRef.current !== null) {
          pausedMsRef.current += Date.now() - fullscreenPauseStartedAtRef.current;
          fullscreenPauseStartedAtRef.current = null;
        }
      } else if (!hasSubmitted.current && pauseStartedAtRef.current === null) {
        // Fullscreen exit pauses the quiz clock. The pause is included in the
        // submitted pausedMs value and removed from the per-quiz deadline.
        fullscreenPauseStartedAtRef.current = Date.now();
      }
      setIsFullscreen(fs);
      if (!fs) {
        if (hasSubmitted.current) return;
        sendEvent("FULLSCREEN_EXIT");
        toast.error("Fullscreen exited", "Please stay in fullscreen mode during the quiz.");
      }
    };
    const onCopyPaste = (e: Event) => {
      e.preventDefault();
      sendEvent("COPY_PASTE");
    };

    document.addEventListener("visibilitychange", onVis);
    document.addEventListener("fullscreenchange", onFs);
    document.addEventListener("copy", onCopyPaste);
    document.addEventListener("paste", onCopyPaste);
    document.addEventListener("contextmenu", onCopyPaste);

    return () => {
      document.removeEventListener("visibilitychange", onVis);
      document.removeEventListener("fullscreenchange", onFs);
      document.removeEventListener("copy", onCopyPaste);
      document.removeEventListener("paste", onCopyPaste);
      document.removeEventListener("contextmenu", onCopyPaste);
      if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {});
      }
    };
  }, [attemptData, result]);

  const submitAttempt = useCallback(
    async (answerOverride?: AnswerMap, afterSubmitPath?: string) => {
      if (!attemptData || hasSubmitted.current) return;
      flushQuestionTime();
      hasSubmitted.current = true;
      setSubmitting(true);
      setShowResult(false);

      const finalAnswers = answerOverride ?? answers;
      const mergedAnswers = Object.values(finalAnswers).map((a) => ({
        ...a,
        timeTaken: timeByQuestionRef.current[a.questionId] ?? a.timeTaken ?? 0,
      }));
      try {
        if (pendingProctorEventsRef.current.size > 0) {
          await Promise.allSettled([...pendingProctorEventsRef.current]);
        }
        const res = await api.post<Attempt>(`/attempts/${attemptData.attempt.id}/submit`, {
          answers: mergedAnswers,
          pausedMs: Math.max(0, Math.round(totalPausedMs())),
        });
        cache.invalidate("student:dashboard");
        cache.invalidatePrefix("history:");
        // The quiz list shows both the global attempt count and this student's
        // attempt count, so it must be refetched after submitting.
        cache.invalidatePrefix("quizzes:student:");
        cache.invalidate(`quiz:${id}`);
        cache.invalidate(`attempt:${id}`);
        cache.invalidate(`leaderboard:${id}`);
        cache.invalidate(`analytics:${id}`);
        if (document.fullscreenElement) {
          await document.exitFullscreen().catch(() => {});
        }
        localStorage.removeItem(`quiz-progress:${attemptData.attempt.id}`);
        if (afterSubmitPath) navigate(afterSubmitPath);
        else setResult(res);
      } catch (err) {
        hasSubmitted.current = false;
        setSubmitting(false);
        toast.error("Failed to submit quiz", (err as Error).message);
      }
    },
    [attemptData, answers, id, navigate, totalPausedMs],
  );

  useEffect(() => {
    if (!attemptData || result) return;
    return registerActiveAttemptSubmitter(async () => {
      if (hasSubmitted.current) return true;
      await submitAttempt();
      return hasSubmitted.current;
    });
  }, [attemptData, result, submitAttempt]);

  // BrowserRouter does not expose a route blocker, so guard the history APIs
  // while an attempt is active. This covers sidebar links, cards, buttons and
  // browser Back/Forward navigation, not only the quiz's Quit button.
  useEffect(() => {
    if (!attemptData || result || hasSubmitted.current) return;
    const originalPushState = window.history.pushState.bind(window.history);
    const originalReplaceState = window.history.replaceState.bind(window.history);
    const quizLocation = window.location.href;

    const destination = (value: string | URL) => {
      const url = new URL(String(value), window.location.href);
      return `${url.pathname}${url.search}${url.hash}`;
    };

    const guard = (target: string, commit: () => void) => {
      if (bypassNavigationRef.current || hasSubmitted.current) {
        commit();
        return;
      }
      if (pendingExitRef.current) return;
      pendingExitRef.current = target;
      setPendingExitTarget(target);
    };

    window.history.pushState = ((state: unknown, unused: string, url?: string | URL | null) => {
      if (!url) return originalPushState(state, unused, url);
      guard(destination(url), () => originalPushState(state, unused, url));
    }) as typeof window.history.pushState;
    window.history.replaceState = ((state: unknown, unused: string, url?: string | URL | null) => {
      if (!url) return originalReplaceState(state, unused, url);
      guard(destination(url), () => originalReplaceState(state, unused, url));
    }) as typeof window.history.replaceState;

    const onPopState = () => {
      const target = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      originalPushState(window.history.state, "", quizLocation);
      if (bypassNavigationRef.current || hasSubmitted.current) return;
      if (pendingExitRef.current) return;
      pendingExitRef.current = target;
      setPendingExitTarget(target);
    };
    window.addEventListener("popstate", onPopState);

    return () => {
      window.history.pushState = originalPushState;
      window.history.replaceState = originalReplaceState;
      window.removeEventListener("popstate", onPopState);
    };
  }, [attemptData, navigate, result, submitAttempt]);

  const handleQuit = useCallback(() => {
    navigate("/student/quizzes");
  }, [navigate]);

  const endPause = useCallback(() => {
    if (pauseStartedAtRef.current !== null) {
      pausedMsRef.current += Date.now() - pauseStartedAtRef.current;
      pauseStartedAtRef.current = null;
    }
  }, []);

  const finishFinalAnswer = useCallback(() => {
    const finalAnswers = finalAnswersRef.current;
    if (!finalAnswers || hasSubmitted.current) return;
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    endPause();
    setFinalAnswerPending(false);
    void submitAttempt(finalAnswers);
  }, [endPause, submitAttempt]);

  /** Move on without submitting the whole quiz (last question submits). */
  const advance = useCallback(
    (answerOverride?: AnswerMap) => {
      if (!attemptData) return;
      if (currentIndex >= attemptData.questions.length - 1) {
        void submitAttempt(answerOverride);
      } else {
        setCurrentIndex((index) => index + 1);
      }
    },
    [attemptData, currentIndex, submitAttempt],
  );

  const handleAnswer = useCallback(
    (answer: AnswerPayload) => {
      if (!attemptData || hasSubmitted.current) return;
      if (attemptData.quiz.revealAnswers === "DURING_ATTEMPT" && answers[answer.questionId]) return;
      flushQuestionTime();

      const updated = { ...answers, [answer.questionId]: answer };
      setAnswers(updated);

      const currentQuestion = attemptData.questions[currentIndex];
      const isLast = currentIndex === attemptData.questions.length - 1;
      const revealMode = attemptData.quiz.revealAnswers === "DURING_ATTEMPT";

      if (!revealMode) {
        advance(updated);
        return;
      }

      // Only DURING_ATTEMPT quizzes carry correctness data to the client.
      const isCorrect = isAnswerCorrect(currentQuestion, answer);

      setLastCorrect(isCorrect);
      setShowResult(true);
      // The countdown pauses while feedback is on screen; record that time so
      // it is excluded from the server-reported time taken.
      pauseStartedAtRef.current = Date.now();
      if (isLast) {
        finalAnswersRef.current = updated;
        setFinalAnswerPending(true);
        feedbackTimerRef.current = setTimeout(() => {
          endPause();
          setFinalAnswerPending(false);
          setShowResult(false);
          setLastCorrect(null);
          void submitAttempt(updated);
        }, FINAL_FEEDBACK_DELAY_MS);
        return;
      }
      feedbackTimerRef.current = setTimeout(() => {
        endPause();
        setShowResult(false);
        setLastCorrect(null);
        setCurrentIndex((index) => index + 1);
      }, REVEAL_DELAY_MS);
    },
    [attemptData, answers, currentIndex, advance, endPause, submitAttempt],
  );

  const handleSkip = useCallback(() => {
    if (!attemptData || hasSubmitted.current) return;
    advance();
  }, [attemptData, advance]);

  const handleQuestionTimeUp = useCallback(() => {
    if (!attemptData || hasSubmitted.current) return;
    // A per-question timeout silently moves on; the question stays unattempted.
    advance();
  }, [attemptData, advance]);

  const handleQuizTimeUp = useCallback(() => {
    void submitAttempt();
  }, [submitAttempt]);

  if (loading) return <LoadingSpinner className="mt-20" />;
  if (fullscreenStartRequired && !attemptData) {
    return (
      <div className="mx-auto flex min-h-[65vh] max-w-lg items-center justify-center">
        <div className="w-full rounded-xl border border-primary/30 bg-card p-8 text-center shadow-lg">
          <ShieldAlert className="mx-auto mb-4 h-10 w-10 text-primary" />
          <h1 className="font-display text-xl font-bold">Fullscreen is required</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            This quiz uses anti-cheat monitoring. Enter fullscreen before the attempt begins.
          </p>
          <Button type="button" className="mt-6" onClick={() => void enterFullscreenAndStart()}>
            <Maximize2 className="h-4 w-4" /> Enter Fullscreen and Start
          </Button>
        </div>
      </div>
    );
  }
  if (result) return <QuizResults attempt={result} />;
  if (submitting) {
    return (
      <div className="flex min-h-[70vh] flex-col items-center justify-center gap-4 animate-fade-in">
        <div className="h-10 w-10 rounded-full border-4 border-primary border-t-transparent animate-spin" />
        <p className="font-display text-lg font-semibold text-foreground">Submitting your answers…</p>
        <p className="text-sm text-muted-foreground">Please wait a moment</p>
      </div>
    );
  }
  if (!attemptData) return null;

  const { quiz, questions } = attemptData;
  if (quiz.antiCheat && !isFullscreen) {
    return (
      <div className="mx-auto flex min-h-[65vh] max-w-lg items-center justify-center">
        <div className="w-full rounded-xl border border-amber-500/40 bg-card p-8 text-center shadow-lg">
          <ShieldAlert className="mx-auto mb-4 h-10 w-10 text-amber-400" />
          <h1 className="font-display text-xl font-bold">Return to fullscreen</h1>
          <p className="mt-2 text-sm text-muted-foreground">The quiz is paused until fullscreen mode is restored.</p>
          <Button type="button" variant="outline" className="mt-6" onClick={() => void enterFullscreenAndStart()}>
            <Maximize2 className="h-4 w-4" /> Re-enter Fullscreen
          </Button>
        </div>
      </div>
    );
  }
  const question = questions[currentIndex];
  const lockedByReveal = quiz.revealAnswers === "DURING_ATTEMPT" && Boolean(answers[question.id]);
  const revisitedCorrect = lockedByReveal ? isAnswerCorrect(question, answers[question.id]) : false;
  const progress = ((currentIndex + 1) / questions.length) * 100;
  const remainingSeconds =
    quiz.timerType === "PER_QUIZ" && attemptData.attempt.expiresAt
      ? Math.max(
          0,
          Math.floor((new Date(attemptData.attempt.expiresAt).getTime() - (Date.now() - totalPausedMs())) / 1000),
        )
      : (quiz.timerSeconds ?? 0);

  // Group questions by section for the navigator
  const sections = questions.reduce<Array<{ name: string; items: Array<{ q: Question; idx: number }> }>>(
    (acc, q, idx) => {
      const name = q.section?.trim() || "Questions";
      const existing = acc.find((s) => s.name === name);
      if (existing) existing.items.push({ q, idx });
      else acc.push({ name, items: [{ q, idx }] });
      return acc;
    },
    [],
  );

  // The navigator stays visible during answer feedback (just disabled) so the
  // page does not appear to lose its UI for the feedback moment.
  const canJump = quiz.timerType !== "PER_QUESTION";

  return (
    <div className="mx-auto max-w-2xl space-y-5 animate-slide-up">
      {quiz.antiCheat && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-amber-300">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>
              Anti-cheat active · Warnings: <strong>{proctorWarnings}</strong>
            </span>
          </div>
          {!isFullscreen && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 text-xs gap-1"
              onClick={() => document.documentElement.requestFullscreen?.().catch(() => {})}
            >
              <Maximize2 className="h-3 w-3" /> Enter Fullscreen
            </Button>
          )}
        </div>
      )}

      {/* Header */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h1 className="font-display text-lg font-bold text-foreground truncate pr-4">
            {quiz.title}
          </h1>
          <Button
            variant="ghost"
            size="sm"
            className="shrink-0"
            onClick={handleQuit}
          >
            Quit
          </Button>
        </div>
        <div className="space-y-1">
          <Progress value={progress} className="h-1.5" />
          <p className="text-xs text-muted-foreground text-right">
            {currentIndex + 1} of {questions.length}
          </p>
        </div>
      </div>

      {quiz.timerType !== "NONE" && (quiz.timerSeconds || remainingSeconds > 0) && (
        <Timer
          key={quiz.timerType === "PER_QUESTION" ? currentIndex : "quiz"}
          seconds={quiz.timerType === "PER_QUIZ"
            ? remainingSeconds
            : (questionTimeLeftRef.current[question.id] ?? quiz.timerSeconds ?? 0)}
          totalSeconds={quiz.timerType === "PER_QUIZ" ? (quiz.timerSeconds ?? remainingSeconds) : (quiz.timerSeconds ?? 0)}
          running={!showResult && !submitting && (!quiz.antiCheat || isFullscreen)}
          onTick={quiz.timerType === "PER_QUESTION" ? (value) => {
            questionTimeLeftRef.current[question.id] = value;
          } : undefined}
          onTimeUp={quiz.timerType === "PER_QUESTION" ? handleQuestionTimeUp : handleQuizTimeUp}
        />
      )}

      <QuestionCard
        key={question.id}
        question={question}
        index={currentIndex}
        total={questions.length}
        answer={answers[question.id]}
        onAnswer={handleAnswer}
        onSkip={handleSkip}
        showResult={showResult || lockedByReveal}
        isCorrect={showResult ? (lastCorrect ?? false) : revisitedCorrect}
        disabled={submitting || lockedByReveal}
      />

      {finalAnswerPending && (
        <div className="mx-auto w-full max-w-2xl rounded-xl border border-primary/30 bg-primary/10 p-4 text-center">
          <p className="text-sm font-semibold text-foreground">Final answer recorded</p>
          <p className="mt-1 text-xs text-muted-foreground">
            The timer is paused. This review time will not be added to your quiz time.
          </p>
          <Button type="button" size="sm" className="mt-3" onClick={finishFinalAnswer}>
            End Test Now
          </Button>
        </div>
      )}

      {/* Section & Question Navigator */}
      {canJump && questions.length > 1 && (
        <div className="rounded-xl border border-border bg-card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-display font-semibold uppercase tracking-wider text-muted-foreground">
              Section &amp; Question Navigator
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void submitAttempt()}
              disabled={submitting || showResult}
            >
              Submit Quiz
            </Button>
          </div>
          <div className="space-y-2.5">
            {sections.map((sec) => (
              <div key={sec.name} className="space-y-1.5">
                {sections.length > 1 && (
                  <p className="text-xs font-medium text-muted-foreground">{sec.name}</p>
                )}
                <div className="flex flex-wrap gap-1.5">
                  {sec.items.map(({ q, idx }) => {
                    const answered = Boolean(answers[q.id]);
                    const isCurrent = idx === currentIndex;
                    return (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => {
                          flushQuestionTime();
                          setCurrentIndex(idx);
                        }}
                        disabled={showResult}
                        className={`h-8 w-8 rounded-md text-xs font-semibold border transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                          isCurrent
                            ? "border-primary bg-primary text-primary-foreground"
                            : answered
                              ? "border-success/50 bg-success/15 text-success"
                              : "border-border bg-background text-muted-foreground hover:border-primary/40"
                        }`}
                      >
                        {idx + 1}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      <ConfirmDialog
        open={Boolean(pendingExitTarget)}
        onOpenChange={(open) => {
          if (!open) {
            pendingExitRef.current = null;
            setPendingExitTarget(null);
          }
        }}
        title="Leave quiz and submit?"
        description="Your current progress will be submitted as an attempt. Any unanswered questions will be recorded as unanswered, and you will leave this quiz."
        confirmLabel="Submit and leave"
        onConfirm={() => {
          const target = pendingExitRef.current;
          pendingExitRef.current = null;
          setPendingExitTarget(null);
          if (target) void submitAttempt(undefined, target);
        }}
      />
    </div>
  );
}
