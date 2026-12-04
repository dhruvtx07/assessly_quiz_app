import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../lib/api";
import { useAuthStore } from "../stores/authStore";
import LoadingSpinner from "../components/common/LoadingSpinner";
import QuizResults from "../components/quiz/QuizResults";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { Card, CardContent } from "../components/ui/card";
import {
  BookOpen,
  Clock,
  Users,
  Radio,
  Trophy,
  ArrowRight,
  Link2Off,
  GraduationCap,
} from "lucide-react";
import { cn } from "../lib/utils";
import type { SharePayload, SharedQuiz } from "../types";
import ThemeToggle from "../components/common/ThemeToggle";

function timerLabel(quiz: Pick<SharedQuiz, "timerType" | "timerSeconds">): string | null {
  if (quiz.timerType === "NONE" || !quiz.timerSeconds) return null;
  return quiz.timerType === "PER_QUIZ"
    ? `${quiz.timerSeconds}s total`
    : `${quiz.timerSeconds}s per question`;
}

function loginUrl(redirect: string): string {
  return `/login?redirect=${encodeURIComponent(redirect)}`;
}

export default function SharePage() {
  const { token } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const [payload, setPayload] = useState<SharePayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    setLoading(true);
    api
      .get<SharePayload>(`/share/${encodeURIComponent(token)}`)
      .then((data) => {
        if (cancelled) return;
        setPayload(data);
        setLoading(false);
      })
      .catch((err: Error) => {
        if (cancelled) return;
        setError(err.message);
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const sharePath = `/share/${token ?? ""}`;

  const header = (
    <header className="border-b border-border/60 bg-card/40 backdrop-blur">
      <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-3.5">
        <Link to="/" className="flex items-center gap-2.5">
          <img src="/icon.svg" alt="" className="h-8 w-8 object-contain" />
          <span className="font-display text-lg font-bold tracking-tight">AssessLy</span>
        </Link>
        <div className="flex items-center gap-2.5">
          <ThemeToggle />
          {user ? (
            <Link
              to="/"
              className="text-sm font-display font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              {user.name.split(" ")[0]}&apos;s dashboard
            </Link>
          ) : (
            <Link
              to={loginUrl(sharePath)}
              className="text-sm font-display font-semibold text-primary transition-colors hover:text-primary/80"
            >
              Sign in
            </Link>
          )}
        </div>
      </div>
    </header>
  );

  if (loading) {
    return (
      <div className="min-h-screen bg-background">
        {header}
        <LoadingSpinner className="mt-24" />
      </div>
    );
  }

  if (error || !payload) {
    return (
      <div className="min-h-screen bg-background">
        {header}
        <main className="mx-auto flex max-w-md flex-col items-center px-4 py-20 text-center animate-slide-up">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
            <Link2Off className="h-7 w-7" />
          </div>
          <h1 className="font-display text-2xl font-bold">Link unavailable</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {error ?? "This share link is invalid or has expired."}
          </p>
          <Link to="/" className="mt-6">
            <Button variant="outline">Go to AssessLy</Button>
          </Link>
        </main>
      </div>
    );
  }

  const openTarget = (target: string) => {
    if (!user) {
      navigate(loginUrl(target));
      return;
    }
    navigate(target);
  };

  return (
    <div className="min-h-screen bg-background">
      {header}

      <main className="mx-auto max-w-2xl px-4 py-8 sm:py-12">
        {payload.kind === "quiz" && (
          <div className="space-y-5 animate-slide-up">
            <div className="text-center">
              <Badge variant="secondary" className="mb-3">
                <BookOpen className="mr-1 h-3 w-3" /> Shared quiz
              </Badge>
              <h1 className="font-display text-3xl font-bold leading-tight">{payload.quiz.title}</h1>
              {payload.quiz.description && (
                <p className="mx-auto mt-2 max-w-lg text-muted-foreground">{payload.quiz.description}</p>
              )}
            </div>

            <Card className="relative overflow-hidden">
              <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/60 to-transparent" />
              <CardContent className="space-y-5 pt-6">
                <div className="grid grid-cols-3 gap-3 text-center">
                  <div className="rounded-xl border border-border bg-card/60 p-3">
                    <BookOpen className="mx-auto mb-1 h-4 w-4 text-primary" />
                    <p className="font-display text-lg font-bold">{payload.quiz.questionCount}</p>
                    <p className="text-xs text-muted-foreground">Questions</p>
                  </div>
                  <div className="rounded-xl border border-border bg-card/60 p-3">
                    <Clock className="mx-auto mb-1 h-4 w-4 text-primary" />
                    <p className="font-display text-lg font-bold">
                      {timerLabel(payload.quiz) ?? "None"}
                    </p>
                    <p className="text-xs text-muted-foreground">Timer</p>
                  </div>
                  <div className="rounded-xl border border-border bg-card/60 p-3">
                    <GraduationCap className="mx-auto mb-1 h-4 w-4 text-primary" />
                    <p className="truncate font-display text-lg font-bold">
                      {payload.quiz.teacherName}
                    </p>
                    <p className="text-xs text-muted-foreground">Teacher</p>
                  </div>
                </div>

                {payload.quiz.category && (
                  <div className="flex justify-center">
                    <Badge variant="outline">{payload.quiz.category}</Badge>
                  </div>
                )}

                {user?.role === "TEACHER" ? (
                  <div className="space-y-2">
                    <p className="text-center text-sm text-muted-foreground">
                      You are signed in as a teacher. Share this link with your students.
                    </p>
                    <Button className="w-full" onClick={() => navigate("/")}>
                      Go to dashboard <ArrowRight className="ml-1 h-4 w-4" />
                    </Button>
                  </div>
                ) : (
                  <Button
                    className="w-full"
                    size="lg"
                    onClick={() => openTarget(`/student/quizzes/${payload.quiz.id}`)}
                  >
                    {user ? "Take this quiz" : "Sign in to take this quiz"}
                    <ArrowRight className="ml-1 h-4 w-4" />
                  </Button>
                )}

                <p className="text-center text-xs text-muted-foreground">
                  Shared by {payload.sharedBy}
                </p>
              </CardContent>
            </Card>

            {!user && (
              <p className="text-center text-sm text-muted-foreground">
                New to AssessLy?{" "}
                <Link
                  to={`/register?redirect=${encodeURIComponent(`/student/quizzes/${payload.quiz.id}`)}`}
                  className="font-medium text-primary hover:text-primary/80"
                >
                  Create an account
                </Link>
              </p>
            )}
          </div>
        )}

        {payload.kind === "live" && (
          <div className="space-y-5 animate-slide-up">
            <div className="text-center">
              <Badge
                variant={payload.session.status === "IN_PROGRESS" ? "default" : "secondary"}
                className="mb-3"
              >
                <Radio className={cn("mr-1 h-3 w-3", payload.session.status === "IN_PROGRESS" && "animate-pulse")} />
                {payload.session.status === "FINISHED"
                  ? "Session ended"
                  : payload.session.status === "IN_PROGRESS"
                    ? "Live now"
                    : "Waiting to start"}
              </Badge>
              <h1 className="font-display text-3xl font-bold leading-tight">
                {payload.session.quiz.title}
              </h1>
              <p className="mt-2 text-muted-foreground">
                Live quiz hosted by {payload.sharedBy}
              </p>
            </div>

            <Card className="relative overflow-hidden border-primary/20 bg-primary/5">
              <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/60 to-transparent" />
              <CardContent className="space-y-5 pt-6 text-center">
                {payload.session.status === "FINISHED" ? (
                  <div className="space-y-3 py-2">
                    <Trophy className="mx-auto h-10 w-10 text-muted-foreground/60" />
                    <p className="font-display text-lg font-semibold">This live session has ended.</p>
                    <p className="text-sm text-muted-foreground">
                      Ask your teacher for a new join code or a scorecard link.
                    </p>
                  </div>
                ) : (
                  <>
                    <div>
                      <p className="text-xs font-display font-semibold uppercase tracking-wider text-muted-foreground">
                        Join code
                      </p>
                      <p className="mt-1 font-mono text-5xl font-bold tracking-[0.25em]">
                        {payload.session.joinCode}
                      </p>
                    </div>

                    <div className="flex items-center justify-center gap-4 text-xs text-muted-foreground">
                      <span className="flex items-center gap-1.5">
                        <BookOpen className="h-3.5 w-3.5" />
                        {payload.session.quiz.questionCount} questions
                      </span>
                      <span className="flex items-center gap-1.5">
                        <Users className="h-3.5 w-3.5" />
                        {payload.session.participantCount} joined
                      </span>
                    </div>

                    {user?.role === "TEACHER" ? (
                      <p className="text-sm text-muted-foreground">
                        You are signed in as a teacher. Share this page with students to let
                        them join with one tap.
                      </p>
                    ) : (
                      <Button
                        className="w-full"
                        size="lg"
                        onClick={() =>
                          openTarget(`/student/live?code=${encodeURIComponent(payload.session.joinCode)}`)
                        }
                      >
                        {user ? "Join live session" : "Sign in to join"}
                        <ArrowRight className="ml-1 h-4 w-4" />
                      </Button>
                    )}
                  </>
                )}
              </CardContent>
            </Card>

            {!user && payload.session.status !== "FINISHED" && (
              <p className="text-center text-sm text-muted-foreground">
                New to AssessLy?{" "}
                <Link
                  to={`/register?redirect=${encodeURIComponent(
                    `/student/live?code=${payload.session.joinCode}`,
                  )}`}
                  className="font-medium text-primary hover:text-primary/80"
                >
                  Create an account
                </Link>
              </p>
            )}
          </div>
        )}

        {payload.kind === "scorecard" && (
          <div className="space-y-4 animate-slide-up">
            <div className="text-center">
              <Badge variant="secondary" className="mb-2">
                <Trophy className="mr-1 h-3 w-3" /> Shared scorecard
              </Badge>
              <p className="text-sm text-muted-foreground">
                {payload.attempt.student?.name ?? "A student"} · shared by {payload.sharedBy}
              </p>
            </div>
            <QuizResults attempt={payload.attempt} showActions={false} />
            <div className="text-center">
              <Link
                to={user ? "/" : loginUrl(sharePath)}
                className="text-sm font-display font-medium text-primary hover:text-primary/80"
              >
                {user ? "Go to your dashboard" : "Sign in to AssessLy"}
              </Link>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
