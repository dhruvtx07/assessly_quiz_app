import { useState, useEffect, useRef } from "react";
import { useSocketStore } from "../../stores/socketStore";
import { useQuizStore } from "../../stores/quizStore";
import { Card, CardContent, CardHeader, CardTitle } from "../../components/ui/card";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import ConfirmDialog from "../../components/common/ConfirmDialog";
import ShareButton from "../../components/share/ShareButton";
import { Users, Play, SkipForward, StopCircle, Copy, Check, Radio, Trophy, ClipboardList, Wifi, WifiOff, AlertCircle } from "lucide-react";
import LiveCountdown from "../../components/quiz/LiveCountdown";
import { toast } from "../../hooks/useToast";
import type { QuizOption } from "../../types";
import { cn } from "../../lib/utils";

export default function TeacherLivePage() {
  const { quizzes, fetchQuizzes, currentQuiz, fetchQuiz } = useQuizStore();
  const {
    connect, createSession, startSession, nextQuestion, endSession, setSessionState,
    admitParticipant, removeParticipant,
    leaveSession, tryResume, resuming, reset, prepareNewSession,
    session, currentQuestion, questionIndex, totalQuestions, questionEndsAt, students, answers, reconnecting,
    sessionResults, sessionState, sessionFinished,
  } = useSocketStore();
  const [copied, setCopied] = useState(false);
  const [createError, setCreateError] = useState("");
  const [creating, setCreating] = useState(false);
  const [advancing, setAdvancing] = useState(false);
  const [requireAdmission, setRequireAdmission] = useState(false);
  const [endSessionOpen, setEndSessionOpen] = useState(false);
  const resumeAttemptedRef = useRef(false);
  const connected = useSocketStore((s) => s.connected);

  // Connect on mount, leave on unmount
  useEffect(() => {
    fetchQuizzes();
    connect();
    return () => leaveSession();
  }, [fetchQuizzes, connect, leaveSession]);

  // Attempt resume once the socket is connected
  useEffect(() => {
    if (!connected || resumeAttemptedRef.current) return;
    resumeAttemptedRef.current = true;
    void tryResume();
  }, [connected, tryResume]);

  useEffect(() => {
    if (session?.quizId) void fetchQuiz(session.quizId);
  }, [session?.quizId, fetchQuiz]);

  const handleCreate = async (quizId: string) => {
    setCreateError("");
    setCreating(true);
    const res = await createSession(quizId, requireAdmission);
    setCreating(false);
    if (!res.success) setCreateError(res.error ?? "Failed to start session");
  };

  const handleNextQuestion = async () => {
    if (advancing) return;
    setAdvancing(true);
    try {
      const result = await nextQuestion();
      if (!result.success) toast.error("Unable to advance question", result.error ?? "Please try again.");
    } finally {
      setAdvancing(false);
    }
  };

  const handleStartNewSession = async () => {
    await prepareNewSession();
    reset();
    connect();
  };

  const handleToggleResults = async (enabled: boolean) => {
    await setSessionState(enabled, sessionState.showLeaderboard);
  };

  const handleToggleLeaderboard = async (enabled: boolean) => {
    await setSessionState(sessionState.showResults, enabled);
  };

  const copyCode = () => {
    if (!session) return;
    navigator.clipboard.writeText(session.joinCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const teacherQuestions = Array.isArray(currentQuiz?.questions) ? currentQuiz.questions : [];
  const teacherQuestion = session?.quizId && currentQuiz?.id === session.quizId
    ? teacherQuestions[questionIndex] ?? currentQuestion
    : currentQuestion;
  const admittedOnlineStudents = students.filter((student) => student.online && student.admitted !== false);
  const waitingStudents = students.filter((student) => student.admitted === false);

  // Show a spinner while attempting resume or starting a new session
  if (resuming || creating) {
    return (
      <div className="flex min-h-[70vh] items-center justify-center">
        <div className="text-center space-y-3">
          <div className="h-8 w-8 mx-auto rounded-full border-4 border-primary border-t-transparent animate-spin" />
          <p className="text-sm text-muted-foreground">
            {creating ? "Starting session…" : "Resuming session…"}
          </p>
        </div>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="space-y-6 animate-slide-up">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Radio className="h-4 w-4 text-primary" />
            <span className="text-xs font-display font-semibold uppercase tracking-wider text-primary">
              Live
            </span>
          </div>
          <h1 className="font-display text-2xl font-bold">Start Live Session</h1>
          <p className="text-muted-foreground mt-1">Select a published quiz to host a live session</p>
          <label className="mt-3 inline-flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={requireAdmission}
              onChange={(e) => setRequireAdmission(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            Enable Waiting Room (manually admit or remove students)
          </label>
        </div>

        {createError && (
          <div className="flex items-start gap-2.5 rounded-lg bg-destructive/10 border border-destructive/20 p-3 text-sm text-destructive">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            {createError === "Socket not connected"
              ? "Not connected to server. Please wait a moment and try again."
              : createError}
          </div>
        )}

        {quizzes.filter((q) => q.isPublished).length === 0 ? (
          <div className="rounded-xl border border-dashed border-border p-16 text-center">
            <Radio className="mx-auto h-10 w-10 text-muted-foreground/40 mb-3" />
            <p className="text-muted-foreground">No published quizzes available. Publish a quiz first.</p>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {quizzes
              .filter((q) => q.isPublished)
              .map((quiz) => (
                <Card key={quiz.id} className="card-lift">
                  <CardHeader className="pb-3">
                    <CardTitle className="text-base">{quiz.title}</CardTitle>
                    <p className="text-sm text-muted-foreground">
                      {quiz._count?.questions || 0} questions
                    </p>
                  </CardHeader>
                  <CardContent>
                    <Button className="w-full" onClick={() => handleCreate(quiz.id)}>
                      <Play className="mr-2 h-4 w-4" /> Start Session
                    </Button>
                  </CardContent>
                </Card>
              ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5 animate-slide-up">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <Radio className={cn("h-3.5 w-3.5", sessionFinished ? "text-muted-foreground" : "text-primary animate-pulse")} />
            <span className={cn("text-xs font-display font-semibold uppercase tracking-wider", sessionFinished ? "text-muted-foreground" : "text-primary")}>
              {sessionFinished ? "Session Ended" : "Live Session"}
            </span>
          </div>
          <h1 className="font-display text-2xl font-bold break-words">{session.quiz?.title}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {reconnecting && <Badge variant="outline">Reconnecting…</Badge>}
          {!sessionFinished && <Button variant="destructive" onClick={() => setEndSessionOpen(true)} size="sm">
            <StopCircle className="mr-2 h-4 w-4" /> End Session
          </Button>}
        </div>
      </div>

      {/* Join code card */}
      <Card className={cn("border-primary/20 bg-primary/5", sessionFinished && "border-border bg-card")}>
        <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
          <div className="min-w-0">
            <p className="text-xs font-display font-semibold uppercase tracking-wider text-muted-foreground mb-1">
              {sessionFinished ? "Session Code (Ended)" : "Join Code"}
            </p>
            <p className="font-mono font-bold text-3xl sm:text-4xl tracking-[0.2em] sm:tracking-[0.25em] text-foreground break-all">
              {session.joinCode}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            {!sessionFinished && <Button variant="outline" size="sm" onClick={copyCode}>
              {copied ? (
                <><Check className="mr-2 h-4 w-4 text-success" /> Copied!</>
              ) : (
                <><Copy className="mr-2 h-4 w-4" /> Copy</>
              )}
            </Button>}
            {!sessionFinished && <ShareButton kind="live" id={session.id} label="Share link" />}
            <div className="flex items-center gap-2 rounded-lg bg-card border border-border px-3 py-2">
              <Users className="h-4 w-4 text-muted-foreground" />
              <span className="font-display font-bold">{admittedOnlineStudents.length}</span>
              {students.length > admittedOnlineStudents.length && (
                <span className="text-xs text-muted-foreground">
                  /{students.length} ({waitingStudents.length} waiting)
                </span>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Waiting Room - admission controls remain available throughout the session */}
      {session.requireAdmission && !sessionFinished && (
        <Card className="border-amber-500/40 bg-amber-500/5">
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <CardTitle className="text-sm font-display font-semibold uppercase tracking-wider text-amber-400">
                Waiting Room ({waitingStudents.length} pending)
              </CardTitle>
              {waitingStudents.length > 0 && (
                <div className="flex w-full sm:w-52 items-center justify-end gap-2">
                  <Button size="sm" className="h-8 min-w-0 flex-1 justify-center px-0" variant="default" onClick={() => waitingStudents.forEach((student) => admitParticipant(student.studentId))}>
                    Admit all
                  </Button>
                  <Button size="sm" className="h-8 min-w-0 flex-1 justify-center px-0" variant="destructive" onClick={() => waitingStudents.forEach((student) => removeParticipant(student.studentId))}>
                    Decline all
                  </Button>
                </div>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-2">
            {students
              .filter((s) => s.admitted === false)
              .map((s) => (
                <div key={s.studentId} className="flex items-center justify-between rounded-lg border border-border bg-card px-3 py-2">
                  <span className="text-sm font-medium">{s.name}</span>
                  <div className="flex w-52 items-center justify-end gap-2">
                    <Button size="sm" className="h-8 min-w-0 flex-1 justify-center px-0" variant="default" onClick={() => admitParticipant(s.studentId)}>
                      Admit
                    </Button>
                    <Button size="sm" className="h-8 min-w-0 flex-1 justify-center px-0" variant="destructive" onClick={() => removeParticipant(s.studentId)}>
                      Decline
                    </Button>
                  </div>
                </div>
              ))}
            {students.every((s) => s.admitted !== false) && (
              <p className="rounded-lg border border-dashed border-amber-500/30 px-3 py-3 text-center text-sm text-muted-foreground">
                No students are waiting for admission.
              </p>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-display font-semibold uppercase tracking-wider text-muted-foreground">
            Student Actions
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <label className="flex items-center justify-between cursor-pointer rounded-xl border border-border px-4 py-3 hover:bg-accent/40 transition-colors">
            <div className="flex items-center gap-3"><ClipboardList className="h-4 w-4 text-muted-foreground" /><span className="text-sm font-medium">Show individual results to students</span></div>
            <input type="checkbox" checked={sessionState.showResults} onChange={(e) => handleToggleResults(e.target.checked)} className="h-4 w-4 accent-[oklch(0.74_0.16_80)]" />
          </label>
          <label className="flex items-center justify-between cursor-pointer rounded-xl border border-border px-4 py-3 hover:bg-accent/40 transition-colors">
            <div className="flex items-center gap-3"><Trophy className="h-4 w-4 text-muted-foreground" /><span className="text-sm font-medium">Show leaderboard to students</span></div>
            <input type="checkbox" checked={sessionState.showLeaderboard} onChange={(e) => handleToggleLeaderboard(e.target.checked)} className="h-4 w-4 accent-[oklch(0.74_0.16_80)]" />
          </label>
          {!sessionFinished && <Button variant="destructive" className="w-full" onClick={() => setEndSessionOpen(true)}>
            <StopCircle className="mr-2 h-4 w-4" /> Terminate Session
          </Button>}
        </CardContent>
      </Card>

      {!currentQuestion && !sessionFinished ? (
        <Button size="lg" className="w-full" onClick={() => startSession()} disabled={admittedOnlineStudents.length === 0}>
          <Play className="mr-2 h-5 w-5" />
          Start Quiz
          {admittedOnlineStudents.length > 0 && (
            <span className="ml-1 text-primary-foreground/70">
              ({admittedOnlineStudents.length} joined)
            </span>
          )}
        </Button>
      ) : !currentQuestion && sessionFinished ? (
        /* Session complete - show results + actions */
        <div className="space-y-5">
          <div className="flex items-center gap-2">
            <Trophy className="h-5 w-5 text-primary" />
              <h2 className="font-display text-lg font-bold">Quiz Complete - Results</h2>
          </div>

          <Card>
            <CardContent className="pt-4 pb-2">
              <div className="space-y-2">
                {sessionResults.map((r, i) => (
                  <div
                    key={r.studentId}
                    className={cn(
                      "flex items-center justify-between rounded-lg border px-4 py-2.5",
                      i === 0 ? "border-primary/30 bg-primary/5" : "border-border bg-card"
                    )}
                  >
                    <div className="flex items-center gap-3">
                      <span className="font-display font-bold text-sm w-5 text-muted-foreground">{i + 1}</span>
                      <span className="font-medium text-sm">{r.studentName}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-sm text-muted-foreground">{r.score}/{r.totalPoints} pts</span>
                      <Badge variant={r.percentage >= 70 ? "success" : r.percentage >= 40 ? "secondary" : "destructive"}>
                        {Math.round(r.percentage)}%
                      </Badge>
                    </div>
                  </div>
                ))}
                {sessionResults.length === 0 && (
                  <p className="text-sm text-muted-foreground text-center py-4">No student results recorded.</p>
                )}
              </div>
            </CardContent>
          </Card>

          <Button size="lg" className="w-full" onClick={() => void handleStartNewSession()}>
            <Play className="mr-2 h-5 w-5" /> Start a New Session
          </Button>

        </div>
      ) : (
        <div className="space-y-4">
          <LiveCountdown
            endsAt={questionEndsAt}
            label="Time left"
            idleLabel="Teacher-paced - no timer for this question"
          />

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <Badge>Q {questionIndex + 1}/{totalQuestions}</Badge>
                <Badge variant="secondary">{answers.length} answered</Badge>
              </div>
              <CardTitle className="mt-3 text-lg leading-snug">
                {teacherQuestion?.text ?? currentQuestion?.text ?? "Waiting for the current question..."}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {teacherQuestion?.options && (
                <div className="space-y-2">
                  {(teacherQuestion.options as QuizOption[]).map((opt, i) => {
                    const count = answers.filter((a) => Array.isArray(a.selectedOption) ? a.selectedOption.includes(i) : a.selectedOption === i).length;
                    const pct = answers.length > 0 ? (count / answers.length) * 100 : 0;
                    const isCorrect = Boolean(opt.isCorrect);
                    return (
                      <div key={i} className={cn("flex items-center gap-3 rounded-lg p-1.5", isCorrect && "bg-success/10 ring-1 ring-success/30")}>
                        <span className={cn("w-6 font-display text-sm font-bold", isCorrect ? "text-success" : "text-muted-foreground")}>
                          {String.fromCharCode(65 + i)}
                        </span>
                        <span className={cn("w-28 truncate text-sm", isCorrect && "font-semibold text-success")}>{opt.text}</span>
                        <div className="flex-1 h-7 rounded-lg bg-secondary overflow-hidden">
                          <div
                            className="h-full bg-primary/70 rounded-lg transition-all duration-500 flex items-center px-3"
                            style={{ width: `${Math.max(pct, 2)}%` }}
                          >
                            {count > 0 && (
                              <span className="text-xs font-bold text-primary-foreground">{count}</span>
                            )}
                          </div>
                        </div>
                        <span className="w-8 text-xs text-right text-muted-foreground">{Math.round(pct)}%</span>
                        {isCorrect && <Badge variant="success" className="shrink-0 text-[10px]">Correct</Badge>}
                      </div>
                    );
                  })}
                </div>
              )}
              {!teacherQuestion?.options && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between rounded-lg border border-primary/20 bg-primary/5 px-3 py-2">
                    <span className="text-sm font-medium">Responses received</span>
                    <Badge variant="secondary" className="font-display">{answers.length}</Badge>
                  </div>
                  {teacherQuestion?.correctAnswer && (
                    <div className="rounded-lg border border-success/30 bg-success/10 px-3 py-2 text-sm text-success">
                      <span className="font-semibold">Correct answer:</span> {teacherQuestion.correctAnswer}
                    </div>
                  )}
                  {answers.length === 0 && (
                    <p className="rounded-lg border border-dashed border-border px-3 py-3 text-center text-sm text-muted-foreground">
                      No responses yet
                    </p>
                  )}
                  {answers.map((answer) => (
                    <div key={answer.studentId} className="flex items-center justify-between rounded-md border border-border/70 px-3 py-2 text-sm">
                      <span className="truncate text-muted-foreground">{answer.textAnswer || "No answer"}</span>
                      <Badge variant={answer.isCorrect ? "success" : "destructive"}>{answer.isCorrect ? "Correct" : "Incorrect"}</Badge>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Button size="lg" className="w-full" onClick={() => void handleNextQuestion()} disabled={advancing}>
            <SkipForward className="mr-2 h-5 w-5" /> Next Question
          </Button>
        </div>
      )}

      {/* Student roster with online/offline presence */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-display font-semibold uppercase tracking-wider text-muted-foreground">
            Students ({admittedOnlineStudents.length} admitted online
            {waitingStudents.length > 0
              ? `, ${waitingStudents.length} waiting`
              : students.length > admittedOnlineStudents.length
                ? `, ${students.length - admittedOnlineStudents.length} away`
              : ""}
            )
          </CardTitle>
        </CardHeader>
        <CardContent>
          {students.length === 0 ? (
            <p className="text-sm text-muted-foreground">Waiting for students to join…</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {students.map((s) => (
                <div key={s.studentId} className="flex items-center gap-1.5">
                  {s.admitted === false ? (
                    <Radio className="h-3 w-3 text-amber-400 shrink-0" />
                  ) : s.online ? (
                    <Wifi className="h-3 w-3 text-success shrink-0" />
                  ) : (
                    <WifiOff className="h-3 w-3 text-muted-foreground shrink-0" />
                  )}
                  <Badge variant={s.admitted === false ? "outline" : s.online ? "secondary" : "outline"} className={cn(!s.online && s.admitted !== false && "opacity-50", s.admitted === false && "border-amber-500/40 text-amber-400")}>
                    {s.name}{s.admitted === false ? " - Waiting" : ""}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={endSessionOpen}
        onOpenChange={setEndSessionOpen}
        aria-label="End Live Session"
        description="This will end the session for all connected students. You cannot restart it once ended."
        confirmLabel="End Session"
        onConfirm={async () => {
          const res = await endSession();
          if (res.success) toast.success("Session ended", "The live session has been terminated.");
          else toast.error("Failed to end session", res.error);
        }}
      />
    </div>
  );
}
