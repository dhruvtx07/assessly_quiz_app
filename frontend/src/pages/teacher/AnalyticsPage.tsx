import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { api } from "../../lib/api";
import { cache } from "../../lib/cache";
import { Card, CardContent, CardHeader, CardTitle } from "../../components/ui/card";
import { Badge } from "../../components/ui/badge";
import { Progress } from "../../components/ui/progress";
import { formatDate, formatTime } from "../../lib/utils";
import LoadingSpinner from "../../components/common/LoadingSpinner";
import { useQuizStore } from "../../stores/quizStore";
import { BarChart3, Users, Sparkles, ShieldAlert, Loader2, ChevronDown, ChevronUp } from "lucide-react";
import { Button } from "../../components/ui/button";
import { toast } from "../../hooks/useToast";
import type { QuizAnalytics, QuizStudentStats } from "../../types";

export default function AnalyticsPage() {
  const { quizzes, fetchQuizzes } = useQuizStore();
  const { id: routeQuizId } = useParams<{ id: string }>();
  const [selectedQuiz, setSelectedQuiz] = useState<string | null>(routeQuizId ?? null);
  const [analytics, setAnalytics] = useState<QuizAnalytics | null>(null);
  const [students, setStudents] = useState<QuizStudentStats[]>([]);
  const [loading, setLoading] = useState(false);
  const [studentsLoading, setStudentsLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [insights, setInsights] = useState<{
    summary: {
      strongAreas: Array<{ area: string; accuracy: number; avgTimeSeconds: number }>;
      weakAreas: Array<{ area: string; accuracy: number; avgTimeSeconds: number }>;
    };
    aiNarrative: string | null;
  } | null>(null);
  const [insightsLoading, setInsightsLoading] = useState(false);
  const [insightsOpen, setInsightsOpen] = useState(false);
  const insightsRequestId = useRef(0);

  const loadInsights = useCallback(async (quizId: string) => {
    const requestId = ++insightsRequestId.current;
    setInsightsLoading(true);
    try {
      const data = await api.post<typeof insights>("/ai/insights", { quizId });
      if (requestId === insightsRequestId.current) {
        setInsights(data);
      }
    } catch (err) {
      if (requestId === insightsRequestId.current) {
        toast.error("Failed to load insights", (err as Error).message);
        setInsights(null);
      }
    } finally {
      if (requestId === insightsRequestId.current) {
        setInsightsLoading(false);
      }
    }
  }, []);

  const handleQuizSelect = (quizId: string) => {
    if (quizId === selectedQuiz) return;
    setSelectedQuiz(quizId);
    // Reset insights so stale data from the previously selected quiz is never shown
    setInsights(null);
    setInsightsLoading(false);
    setInsightsOpen(false);
  };

  useEffect(() => {
    fetchQuizzes({ limit: 100 });
  }, [fetchQuizzes]);

  useEffect(() => {
    // Sync selection when arriving via a deep link like /teacher/quizzes/:id/analytics
    setSelectedQuiz(routeQuizId ?? null);
    // Avoid showing insights from a previously viewed quiz while switching
    setInsights(null);
    setInsightsLoading(false);
    setInsightsOpen(false);
  }, [routeQuizId]);

  useEffect(() => {
    if (!selectedQuiz) {
      setAnalytics(null);
      setStudents([]);
      return;
    }

    const analyticsKey = `analytics:${selectedQuiz}`;
    const studentsKey = `students:${selectedQuiz}`;
    const staleAnalytics = cache.get<QuizAnalytics>(analyticsKey);
    const staleStudents = cache.get<QuizStudentStats[]>(studentsKey);
    setAnalytics(staleAnalytics ?? null);
    setStudents(staleStudents ?? []);
    setLoading(!staleAnalytics);
    setStudentsLoading(!staleStudents);

    const unsubAnalytics = cache.subscribe<QuizAnalytics>(analyticsKey, (fresh) => {
      setAnalytics(fresh);
      setLoading(false);
    });
    const unsubStudents = cache.subscribe<QuizStudentStats[]>(studentsKey, (fresh) => {
      setStudents(fresh);
      setStudentsLoading(false);
    });

    cache
      .fetch<QuizAnalytics>(analyticsKey, () =>
        api.get<QuizAnalytics>(`/quizzes/${selectedQuiz}/analytics`)
      )
      .then((data) => {
        setAnalytics(data);
        setLoading(false);
      })
      .catch((err: Error) => {
        toast.error("Failed to load analytics", err.message);
        setLoading(false);
      });

    cache
      .fetch<QuizStudentStats[]>(studentsKey, () =>
        api.get<QuizStudentStats[]>(`/quizzes/${selectedQuiz}/students`)
      )
      .then((data) => {
        setStudents(data);
        setStudentsLoading(false);
      })
      .catch((err: Error) => {
        toast.error("Failed to load student stats", err.message);
        setStudentsLoading(false);
      });

    return () => {
      unsubAnalytics();
      unsubStudents();
    };
  }, [selectedQuiz]);

  const handleExport = async () => {
    if (!selectedQuiz) return;
    setExporting(true);
    try {
      const blob = await api.downloadText(`/quizzes/${selectedQuiz}/results/export`);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "quiz_results.csv";
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast.success("Results exported", "Your quiz results are downloading as CSV.");
    } catch (err) {
      toast.error("Export failed", (err as Error).message);
    } finally {
      setExporting(false);
    }
  };

  const statCards = analytics
    ? [
        { label: "Total Attempts", value: analytics.totalAttempts },
        { label: "Average Score", value: analytics.averageScore },
        { label: "Average Percentage", value: `${Math.round(analytics.averagePercentage)}%` },
        { label: "Completion Rate", value: `${Math.round(analytics.completionRate ?? 0)}%` },
        { label: "Answered", value: analytics.answered ?? 0 },
        { label: "Unanswered", value: analytics.unanswered ?? 0 },
      ]
    : [];

  return (
    <div className="space-y-6 animate-slide-up">
      <div>
        <div className="flex items-center gap-2 mb-1">
          <BarChart3 className="h-4 w-4 text-primary" />
          <span className="text-xs font-display font-semibold uppercase tracking-wider text-primary">Analytics</span>
        </div>
        <h1 className="font-display text-2xl font-bold">Performance Analytics</h1>
        <p className="text-muted-foreground mt-1">Review detailed metrics for your quizzes</p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {quizzes.map((q) => (
            <button
              key={q.id}
              onClick={() => handleQuizSelect(q.id)}
              className={`rounded-lg border px-4 py-2 text-sm font-display font-medium transition-colors ${
                selectedQuiz === q.id
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border bg-card hover:border-primary/50 text-foreground"
              }`}
            >
              {q.title}
            </button>
          ))}
        </div>
        {selectedQuiz && (
          <div className="flex flex-none gap-2 whitespace-nowrap">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                if (!selectedQuiz) return;
                setInsightsOpen(true);
                void loadInsights(selectedQuiz);
              }}
              disabled={insightsLoading}
              className="w-28 justify-center gap-1.5 transition-[color,background-color,border-color,box-shadow,transform] disabled:opacity-100"
            >
              <Sparkles className="h-3.5 w-3.5 text-primary" />
              {insightsLoading ? "Analyzing…" : "AI Insights"}
            </Button>
            <Button variant="outline" size="sm" onClick={handleExport} disabled={exporting} className="min-w-[5.7rem] justify-center">
              {exporting ? "Exporting…" : "Export CSV"}
            </Button>
          </div>
        )}
      </div>

      {selectedQuiz && (
        <Card className="border-primary/30">
          <CardHeader className="h-14 justify-center p-4">
            <button
              type="button"
              className="flex w-full items-center justify-between gap-2 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              onClick={() => {
                const next = !insightsOpen;
                setInsightsOpen(next);
                if (next && !insights && selectedQuiz) void loadInsights(selectedQuiz);
              }}
              aria-label={insightsOpen ? "Minimize AI insights" : "Expand AI insights"}
              aria-expanded={insightsOpen}
            >
              <CardTitle className="flex items-center gap-2 leading-none text-sm font-display font-semibold uppercase tracking-wider text-primary">
                <Sparkles className="block h-4 w-4 shrink-0" /> Performance &amp; AI Insights
              </CardTitle>
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:text-foreground">
                {insightsOpen ? <ChevronUp className="block h-4 w-4" /> : <ChevronDown className="block h-4 w-4" />}
              </span>
            </button>
          </CardHeader>
          <div
            className={`grid overflow-hidden transition-[grid-template-rows] duration-200 ease-out ${
              insightsOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
            }`}
            aria-hidden={!insightsOpen}
          >
            <div className={`min-h-0 overflow-hidden transition-opacity duration-150 ease-out ${insightsOpen ? "opacity-100" : "opacity-0"}`}>
              <CardContent className="space-y-3 text-sm">
                  {insightsLoading ? (
                    <div className="flex items-center gap-2 py-2">
                      <Loader2 className="h-4 w-4 animate-spin text-primary" />
                      <span className="text-sm text-muted-foreground">Analyzing performance…</span>
                    </div>
                  ) : insights ? (
                    <>
                      <p className="text-xs text-muted-foreground">
                        A concise interpretation of completed attempts for this quiz. Use the summary below to guide review and follow-up practice.
                      </p>
                      {insights.aiNarrative && (
                        <div className="space-y-2">
                          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">AI interpretation</p>
                          <div className="grid gap-2">
                            {insights.aiNarrative
                              .split(/\r?\n+/)
                              .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").replace(/\*\*/g, "").trim())
                              .filter(Boolean)
                              .map((line, index) => (
                                <div key={`${index}-${line}`} className="flex items-start gap-2 rounded-lg border border-border/70 bg-card/40 px-3 py-2.5">
                                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[11px] font-semibold text-primary">
                                    {index + 1}
                                  </span>
                                  <p className="min-w-0 text-sm leading-relaxed text-foreground">{line}</p>
                                </div>
                              ))}
                          </div>
                        </div>
                      )}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="rounded-lg border border-success/30 bg-success/5 p-3 space-y-1">
                          <p className="text-xs font-semibold uppercase text-success">Strong Areas</p>
                          {insights.summary.strongAreas.length === 0 ? (
                            <p className="text-xs text-muted-foreground">No strong areas yet</p>
                          ) : (
                            insights.summary.strongAreas.map((a) => (
                              <p key={a.area} className="text-xs">
                                {a.area}: <strong>{a.accuracy}%</strong> (avg {a.avgTimeSeconds}s)
                              </p>
                            ))
                          )}
                        </div>
                        <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 space-y-1">
                          <p className="text-xs font-semibold uppercase text-destructive">Weak Areas</p>
                          {insights.summary.weakAreas.length === 0 ? (
                            <p className="text-xs text-muted-foreground">No weak areas detected</p>
                          ) : (
                            insights.summary.weakAreas.map((a) => (
                              <p key={a.area} className="text-xs">
                                {a.area}: <strong>{a.accuracy}%</strong> (avg {a.avgTimeSeconds}s)
                              </p>
                            ))
                          )}
                        </div>
                      </div>
                    </>
                  ) : null}
                </CardContent>
            </div>
          </div>
        </Card>
      )}

      {!selectedQuiz && (
        <div className="rounded-xl border border-dashed border-border p-16 text-center">
          <BarChart3 className="mx-auto h-10 w-10 text-muted-foreground/40 mb-3" />
          <p className="text-muted-foreground">Select a quiz above to view analytics</p>
        </div>
      )}

      {loading && <LoadingSpinner className="mt-10" />}

      {analytics && !loading && (
        <div className="space-y-5 animate-fade-in">
          <div className="grid gap-4 sm:grid-cols-3">
            {statCards.map(({ label, value }) => (
              <Card key={label} className="relative overflow-hidden">
                <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/40 to-transparent" />
                <CardContent className="p-5">
                  <p className="font-display text-3xl font-bold">{value}</p>
                  <p className="text-sm text-muted-foreground mt-1">{label}</p>
                </CardContent>
              </Card>
            ))}
          </div>

          {analytics.totalAttempts === 0 ? (
            <div className="rounded-xl border border-dashed border-border p-12 text-center">
              <p className="text-muted-foreground">No attempts yet. Share the quiz with students to collect data.</p>
            </div>
          ) : (
            <>
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-display font-semibold uppercase tracking-wider text-muted-foreground">
                    Score Distribution
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  {analytics.scoreDistribution.map((bucket) => (
                    <div key={bucket.range} className="flex items-center gap-3">
                      <span className="w-14 text-xs text-muted-foreground font-mono">{bucket.range}</span>
                      <div className="flex-1 h-6 rounded-lg bg-secondary overflow-hidden">
                        <div
                          className="h-full bg-primary/80 rounded-lg transition-all duration-500"
                          style={{
                            width: `${analytics.totalAttempts > 0 ? Math.max((bucket.count / analytics.totalAttempts) * 100, 2) : 2}%`,
                          }}
                        />
                      </div>
                      <span className="w-6 text-xs font-bold text-right">{bucket.count}</span>
                    </div>
                  ))}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-display font-semibold uppercase tracking-wider text-muted-foreground">
                    Question Accuracy
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  {analytics.questionStats.map((q, i) => (
                    <div key={q.questionId} className="space-y-1.5">
                      <div className="flex items-center justify-between text-sm">
                        <span className="flex-1 truncate text-foreground">Q{i + 1}: {q.text}</span>
                        <span className="ml-2 font-display font-semibold">{Math.round(q.accuracy)}%</span>
                      </div>
                      <Progress value={q.accuracy} />
                      <p className="text-xs text-muted-foreground">
                        {q.answered ?? 0} answered
                        {(q.unanswered ?? 0) > 0 ? ` · ${q.unanswered} skipped` : ""}
                        {(q as { avgTimeTaken?: number }).avgTimeTaken
                          ? ` · avg ${(q as { avgTimeTaken?: number }).avgTimeTaken}s`
                          : ""}
                      </p>
                    </div>
                  ))}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="flex items-center gap-2 text-sm font-display font-semibold uppercase tracking-wider text-muted-foreground">
                    <Users className="h-4 w-4" /> Student Performance
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {studentsLoading ? (
                    <LoadingSpinner className="py-6" />
                  ) : students.length === 0 ? (
                    <p className="text-center text-sm text-muted-foreground py-4">No student data yet</p>
                  ) : (
                    <div className="space-y-2">
                      {students.map((entry) => (
                        <div
                          key={entry.student.id}
                          className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3 rounded-lg border border-border bg-card/50 px-4 py-3"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-medium truncate">{entry.student.name}</p>
                            <p className="text-xs text-muted-foreground truncate">{entry.student.email}</p>
                          </div>
                          <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3 shrink-0 sm:text-right">
                            <div>
                              <p className="text-xs text-muted-foreground">
                                {entry.attempts} attempt{entry.attempts === 1 ? "" : "s"}
                              </p>
                              {entry.lastAttemptAt && (
                                <p className="text-xs text-muted-foreground">
                                  Last {formatDate(entry.lastAttemptAt)}
                                </p>
                              )}
                            </div>
                            <Badge variant={entry.bestPercentage >= 70 ? "success" : entry.bestPercentage >= 40 ? "secondary" : "destructive"}>
                              Best {Math.round(entry.bestPercentage)}%
                            </Badge>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-display font-semibold uppercase tracking-wider text-muted-foreground">
                    Recent Attempts
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {analytics.recentAttempts.map((a) => {
                    const tabs = a.tabSwitchCount ?? 0;
                    const fsExits = a.fullscreenExits ?? 0;
                    return (
                    <div key={a.id} className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between rounded-lg border border-border bg-card/50 px-4 py-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate">{a.student?.name}</p>
                        <p className="text-xs text-muted-foreground">{a.completedAt && formatDate(a.completedAt)}</p>
                      </div>
                      <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 sm:gap-3">
                        {(tabs > 0 || fsExits > 0) && (
                          <div className="flex flex-wrap items-center justify-end gap-1.5 text-[11px]">
                            <Badge variant="destructive" className="gap-1 whitespace-nowrap">
                              <ShieldAlert className="h-3 w-3" />
                              Tab switches: {tabs}
                            </Badge>
                            <Badge variant="destructive" className="gap-1 whitespace-nowrap">
                              <ShieldAlert className="h-3 w-3" />
                              Fullscreen exits: {fsExits}
                            </Badge>
                          </div>
                        )}
                        <span className="text-xs text-muted-foreground">{formatTime(a.timeTaken)}</span>
                        <Badge variant={a.percentage >= 70 ? "success" : a.percentage >= 40 ? "secondary" : "destructive"}>
                          {Math.round(a.percentage)}%
                        </Badge>
                      </div>
                    </div>
                  );
                  })}
                </CardContent>
              </Card>
            </>
          )}
        </div>
      )}
    </div>
  );
}
