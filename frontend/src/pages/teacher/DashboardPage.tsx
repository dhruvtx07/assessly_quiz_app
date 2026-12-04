import { useEffect, useState } from "react";
import { useAuthStore } from "../../stores/authStore";
import { api, isUnauthorizedError } from "../../lib/api";
import { cache } from "../../lib/cache";
import { Card, CardContent, CardHeader, CardTitle } from "../../components/ui/card";
import { Badge } from "../../components/ui/badge";
import { Skeleton } from "../../components/ui/skeleton";
import { useNavigate } from "react-router-dom";
import { BookOpen, Users, PlusCircle, ArrowRight, Zap, Trophy, ClipboardList } from "lucide-react";
import { toast } from "../../hooks/useToast";
import { formatDate, formatTime } from "../../lib/utils";
import type { TeacherOverview } from "../../types";

const CACHE_KEY = "teacher:overview";

const StatCard = ({
  value,
  label,
  sub,
}: {
  value: string | number;
  label: string;
  sub?: string;
}) => (
  <Card className="card-lift relative overflow-hidden">
    <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/40 to-transparent" />
    <CardContent className="p-5">
      <p className="font-display text-3xl font-bold text-foreground">{value}</p>
      <p className="mt-1 text-sm font-medium text-foreground">{label}</p>
      {sub && <p className="text-xs text-muted-foreground mt-0.5">{sub}</p>}
    </CardContent>
  </Card>
);

export default function TeacherDashboard() {
  const user = useAuthStore((s) => s.user);
  const navigate = useNavigate();
  const [overview, setOverview] = useState<TeacherOverview | null>(
    cache.get<TeacherOverview>(CACHE_KEY) ?? null
  );

  useEffect(() => {
    cache
      .fetch<TeacherOverview>(CACHE_KEY, () => api.get<TeacherOverview>("/teacher/overview"))
      .then(setOverview)
      .catch((err: Error) => {
        if (!isUnauthorizedError(err)) {
          toast.error("Failed to load dashboard", err.message);
        }
      });

    const unsub = cache.subscribe<TeacherOverview>(CACHE_KEY, setOverview);
    return unsub;
  }, []);

  const firstName = user?.name?.split(" ")[0] ?? "there";

  return (
    <div className="space-y-8 animate-slide-up">
      <div>
        <div className="flex items-center gap-2 mb-1">
          <Zap className="h-4 w-4 text-primary" />
          <span className="text-xs font-display font-semibold uppercase tracking-wider text-primary">
            Teacher Dashboard
          </span>
        </div>
        <h1 className="font-display text-3xl font-bold text-foreground">
          Welcome, {firstName}!
        </h1>
        <p className="text-muted-foreground mt-1">Manage your quizzes and track student performance</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {overview ? (
          <>
            <StatCard
              value={overview.totalQuizzes}
              label="Total Quizzes"
              sub={`${overview.publishedQuizzes} published · ${overview.totalQuestions} questions`}
            />
            <StatCard
              value={overview.completedAttempts}
              label="Completed Attempts"
              sub={`${overview.startedAttempts} started`}
            />
            <StatCard
              value={`${Math.round(overview.completionRate)}%`}
              label="Completion Rate"
              sub="Started to finished"
            />
            <StatCard
              value={overview.uniqueStudents}
              label="Unique Students"
              sub={`${Math.round(overview.averagePercentage)}% average score`}
            />
          </>
        ) : (
          <>
            {[0, 1, 2, 3].map((i) => (
              <Card key={i} className="relative overflow-hidden">
                <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/40 to-transparent" />
                <CardContent className="p-5 space-y-2">
                  <Skeleton className="h-9 w-16" />
                  <Skeleton className="h-4 w-28" />
                  <Skeleton className="h-3 w-20" />
                </CardContent>
              </Card>
            ))}
          </>
        )}
      </div>

      {overview && overview.recentAttempts.length > 0 && (
        <div className="grid gap-5 lg:grid-cols-2">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-sm font-display font-semibold uppercase tracking-wider text-muted-foreground">
                <ClipboardList className="h-4 w-4" /> Recent Attempts
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {overview.recentAttempts.slice(0, 6).map((attempt) => (
                <div
                  key={attempt.id}
                  className="flex items-center justify-between rounded-lg border border-border bg-card/50 px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{attempt.student?.name}</p>
                    <p className="text-xs text-muted-foreground truncate">
                      {attempt.quiz?.title}
                      {attempt.completedAt ? ` · ${formatDate(attempt.completedAt)}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-xs text-muted-foreground">{formatTime(attempt.timeTaken)}</span>
                    <Badge
                      variant={
                        attempt.percentage >= 70
                          ? "success"
                          : attempt.percentage >= 40
                            ? "secondary"
                            : "destructive"
                      }
                    >
                      {Math.round(attempt.percentage)}%
                    </Badge>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-sm font-display font-semibold uppercase tracking-wider text-muted-foreground">
                <Trophy className="h-4 w-4" /> Most Attempted Quizzes
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {overview.topQuizzes.length === 0 ? (
                <p className="text-center text-sm text-muted-foreground py-4">No attempts yet</p>
              ) : (
                overview.topQuizzes.map((quiz) => (
                  <button
                    key={quiz.id}
                    onClick={() => navigate(`/teacher/quizzes/${quiz.id}/analytics`)}
                    className="flex w-full items-center justify-between rounded-lg border border-border bg-card/50 px-4 py-3 text-left transition-colors hover:border-primary/40 hover:bg-accent/50"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate">{quiz.title}</p>
                      <p className="text-xs text-muted-foreground">{quiz.attempts} attempts</p>
                    </div>
                    <Badge variant="secondary">{Math.round(quiz.averagePercentage)}% avg</Badge>
                  </button>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      )}

      <div>
        <p className="font-display text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3">
          Quick Actions
        </p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[
            { label: "Create Quiz", desc: "Build a new quiz from scratch", icon: PlusCircle, path: "/teacher/create", primary: true },
            { label: "My Quizzes", desc: "Manage all your quizzes", icon: BookOpen, path: "/teacher/quizzes" },
            { label: "Analytics", desc: "Review student performance", icon: Users, path: "/teacher/analytics" },
          ].map(({ label, desc, icon: Icon, path, primary }) => (
            <button
              key={path}
              onClick={() => navigate(path)}
              className={`group flex flex-col gap-3 rounded-xl border p-5 text-left transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg hover:shadow-black/20 ${
                primary
                  ? "border-primary/30 bg-primary/10 hover:bg-primary/15 hover:border-primary/50"
                  : "border-border bg-card hover:border-border/80 hover:bg-accent/60"
              }`}
            >
              <div className={`flex h-10 w-10 items-center justify-center rounded-lg ${primary ? "bg-primary/20 text-primary" : "bg-secondary text-muted-foreground"}`}>
                <Icon className="h-5 w-5" />
              </div>
              <div>
                <p className={`font-display font-semibold ${primary ? "text-primary" : "text-foreground"}`}>{label}</p>
                <p className="text-xs text-muted-foreground mt-0.5">{desc}</p>
              </div>
              <ArrowRight className={`h-4 w-4 transition-transform group-hover:translate-x-1 ${primary ? "text-primary" : "text-muted-foreground"}`} />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
