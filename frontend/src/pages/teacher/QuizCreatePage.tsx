import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useQuizStore } from "../../stores/quizStore";
import { api } from "../../lib/api";
import { cache } from "../../lib/cache";
import { Card, CardContent } from "../../components/ui/card";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { DateTimePicker } from "../../components/ui/datetime-picker";
import QuestionEditorCard, {
  createDraftQuestion,
  questionPayload,
  validateQuestion,
  type DraftQuestion,
} from "../../components/teacher/QuestionEditorCard";
import AIQuestionGeneratorCard from "../../components/teacher/AIQuestionGeneratorCard";
import { PlusCircle, Loader2, Save, Sparkles, ArrowRight, ArrowLeft, ChevronDown } from "lucide-react";
import { toast } from "../../hooks/useToast";
import type { AnswerReveal, Question, QuizMode, TimerType } from "../../types";
import { aiFrontendConfig } from "../../config/ai";

const REVEAL_OPTIONS: Array<{ value: AnswerReveal; label: string; description: string }> = [
  { value: "DURING_ATTEMPT", label: "During attempt", description: "Show right/wrong right after each answer" },
  { value: "AFTER_SUBMIT", label: "After submit", description: "Reveal answers on the results screen" },
  { value: "NEVER", label: "Never", description: "Only show the score, never the answers" },
];

export default function QuizCreatePage() {
  const navigate = useNavigate();
  const { createQuiz, updateQuiz } = useQuizStore();
  const [step, setStep] = useState(1);
  const [creating, setCreating] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [savingAll, setSavingAll] = useState(false);
  const [savingIds, setSavingIds] = useState<Set<string>>(new Set());

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("");
  const [timerType, setTimerType] = useState<TimerType>("NONE");
  const [timerSeconds, setTimerSeconds] = useState(60);
  const [revealAnswers, setRevealAnswers] = useState<AnswerReveal>("AFTER_SUBMIT");
  const [quizMode, setQuizMode] = useState<QuizMode>("BOTH");
  const [maxAttempts, setMaxAttempts] = useState("");
  const [maxAttemptsError, setMaxAttemptsError] = useState("");
  const [scheduledAt, setScheduledAt] = useState("");
  const [closesAt, setClosesAt] = useState("");
  const [resultsReleaseAt, setResultsReleaseAt] = useState("");
  const [negativeMarking, setNegativeMarking] = useState(false);
  const [antiCheat, setAntiCheat] = useState(false);

  const [questions, setQuestions] = useState<DraftQuestion[]>([]);
  const [quizId, setQuizId] = useState<string | null>(null);
  const [showAI, setShowAI] = useState(false);

  const invalidCount = questions.filter((question) => validateQuestion(question) !== null).length;
  const unsavedCount = questions.filter((question) => !question.saved).length;
  const hasUnsavedQuestionChanges = unsavedCount > 0;

  const handleCreateQuiz = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!title.trim() || maxAttemptsError) return;
    setCreating(true);
    try {
      const quizPayload = {
        title: title.trim(),
        description: description || undefined,
        category: category || undefined,
        timerType,
        timerSeconds: timerType !== "NONE" ? timerSeconds : undefined,
        quizMode,
        revealAnswers,
        maxAttempts: maxAttempts ? Number(maxAttempts) : null,
        scheduledAt: scheduledAt ? new Date(scheduledAt).toISOString() : null,
        closesAt: closesAt ? new Date(closesAt).toISOString() : null,
        resultsReleaseAt: resultsReleaseAt ? new Date(resultsReleaseAt).toISOString() : null,
        negativeMarking,
        antiCheat,
      };
      const quiz = quizId
        ? await updateQuiz(quizId, quizPayload)
        : await createQuiz(quizPayload);
      setQuizId(quiz.id);
      setStep(2);
    } catch (err) {
      toast.error("Failed to create quiz", (err as Error).message);
    } finally {
      setCreating(false);
    }
  };

  const addQuestion = () => {
    setQuestions((prev) => [...prev, createDraftQuestion()]);
  };

  const updateQuestion = (clientId: string, patch: Partial<DraftQuestion>) => {
    setQuestions((prev) =>
      prev.map((question) =>
        question.clientId === clientId ? { ...question, ...patch, saved: false } : question,
      ),
    );
  };

  const removeQuestion = (clientId: string) => {
    setQuestions((prev) => prev.filter((question) => question.clientId !== clientId));
  };

  const setSaving = (clientId: string, saving: boolean) => {
    setSavingIds((prev) => {
      const next = new Set(prev);
      if (saving) next.add(clientId);
      else next.delete(clientId);
      return next;
    });
  };

  const saveQuestion = async (question: DraftQuestion) => {
    if (!quizId) return;
    const error = validateQuestion(question);
    if (error) {
      toast.error("Question is not ready", error);
      return;
    }

    setSaving(question.clientId, true);
    try {
      if (question.id) {
        await api.put(`/questions/${question.id}`, questionPayload(question));
        setQuestions((prev) =>
          prev.map((item) =>
            item.clientId === question.clientId ? { ...item, saved: true } : item,
          ),
        );
      } else {
        const created = await api.post<Question>(`/${quizId}/questions`, questionPayload(question));
        setQuestions((prev) =>
          prev.map((item) =>
            item.clientId === question.clientId
              ? { ...item, id: created.id, saved: true }
              : item,
          ),
        );
      }
      cache.invalidate(`quiz:${quizId}`);
      cache.invalidatePrefix("quizzes:list");
      cache.invalidatePrefix("quizzes:student:");
      cache.invalidate("teacher:overview");
      toast.success("Question saved");
    } catch (err) {
      toast.error("Failed to save question", (err as Error).message);
    } finally {
      setSaving(question.clientId, false);
    }
  };

  /** Persist every question (and order) in one request. Returns success. */
  const saveAll = async (): Promise<boolean> => {
    if (!quizId || questions.length === 0 || !hasUnsavedQuestionChanges) return true;

    const invalidIndex = questions.findIndex((question) => validateQuestion(question) !== null);
    if (invalidIndex >= 0) {
      toast.error("Please check the issues before saving", "The highlighted questions need attention.");
      return false;
    }

    setSavingAll(true);
    try {
      const saved = await api.put<Question[]>(`/${quizId}/questions`, {
        questions: questions.map(questionPayload),
      });
      setQuestions((prev) =>
        prev.map((question, index) => ({
          ...question,
          id: saved[index]?.id ?? question.id,
          saved: true,
        })),
      );
      cache.invalidate(`quiz:${quizId}`);
      cache.invalidatePrefix("quizzes:list");
      cache.invalidatePrefix("quizzes:student:");
      cache.invalidate("teacher:overview");
      return true;
    } catch (err) {
      toast.error("Failed to save questions", (err as Error).message);
      return false;
    } finally {
      setSavingAll(false);
    }
  };

  const handleSaveAll = async () => {
    const ok = await saveAll();
    if (ok) toast.success("All questions saved");
  };

  const publishQuiz = async () => {
    if (questions.length === 0) {
      toast.error("Add at least one question before publishing");
      return;
    }
    setPublishing(true);
    try {
      const saved = await saveAll();
      if (!saved || !quizId) return;
      // Use the store action (not a raw request) so the quizzes list/state and
      // cached pages are updated immediately after publishing.
      await updateQuiz(quizId, { isPublished: true });
      toast.success("Quiz published!", "Your quiz is now available to students.");
      navigate("/teacher/quizzes");
    } catch (err) {
      toast.error("Failed to publish quiz", (err as Error).message);
    } finally {
      setPublishing(false);
    }
  };

  const saveDraftAndExit = async () => {
    if (questions.length > 0 && !(await saveAll())) return;
    navigate("/teacher/quizzes");
  };

  if (step === 1) {
    return (
      <div className="mx-auto max-w-xl space-y-6 animate-slide-up">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">1</span>
            <span className="text-xs font-display font-semibold uppercase tracking-wider text-primary">Step 1 of 2</span>
          </div>
          <h1 className="font-display text-2xl font-bold">Create New Quiz</h1>
          <p className="text-muted-foreground mt-1">Set up the basic details for your quiz</p>
        </div>
        <Card>
          <CardContent className="pt-6">
            <form onSubmit={handleCreateQuiz} className="space-y-5">
              <div className="space-y-2">
                <Label htmlFor="title">Quiz Title *</Label>
                <Input id="title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="e.g. Math Chapter 1" required autoFocus />
              </div>
              <div className="space-y-2">
                <Label htmlFor="desc">Description</Label>
                <Input id="desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={10000} placeholder="Optional description" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="cat">Category</Label>
                <Input id="cat" value={category} onChange={(e) => setCategory(e.target.value)} maxLength={120} placeholder="e.g. Mathematics" />
              </div>
              <div className="space-y-2">
                <Label>Timer Type</Label>
                <div className="grid grid-cols-3 gap-2">
                  {(["NONE", "PER_QUIZ", "PER_QUESTION"] as TimerType[]).map((type) => (
                    <button
                      key={type}
                      type="button"
                      onClick={() => setTimerType(type)}
                      className={`rounded-lg border-2 p-3 text-center text-sm font-display font-medium transition-colors ${
                        timerType === type ? "border-primary bg-primary/10 text-primary" : "border-border hover:border-primary/40"
                      }`}
                    >
                      {type === "NONE" ? "No Timer" : type === "PER_QUIZ" ? "Per Quiz" : "Per Question"}
                    </button>
                  ))}
                </div>
                {timerType !== "NONE" && (
                  <div className="flex items-center gap-3 mt-2">
                    <Input
                      type="number"
                      value={timerSeconds}
                      onChange={(e) => setTimerSeconds(Number(e.target.value))}
                      min={10}
                      className="w-24"
                    />
                    <span className="text-sm text-muted-foreground">seconds</span>
                  </div>
                )}
              </div>
              <div className="space-y-2">
                <Label>When should students see correct answers?</Label>
                <div className="space-y-2">
                  {REVEAL_OPTIONS.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setRevealAnswers(option.value)}
                      className={`w-full rounded-lg border-2 p-3 text-left transition-colors ${
                        revealAnswers === option.value
                          ? "border-primary bg-primary/10"
                          : "border-border hover:border-primary/40"
                      }`}
                    >
                      <span className="block text-sm font-display font-medium">{option.label}</span>
                      <span className="block text-xs text-muted-foreground mt-0.5">{option.description}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-2">
                {aiFrontendConfig.enableQuizModeSelection && <>
                <Label>Quiz Visibility / Mode</Label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { value: "BOTH", label: "Normal & Live" },
                      { value: "NORMAL", label: "Normal Only" },
                      { value: "LIVE", label: "Live Only" },
                    ] as Array<{ value: QuizMode; label: string }>
                  ).map((m) => (
                    <button
                      key={m.value}
                      type="button"
                      onClick={() => setQuizMode(m.value)}
                      className={`rounded-lg border-2 p-2.5 text-center text-xs font-display font-medium transition-colors ${
                        quizMode === m.value ? "border-primary bg-primary/10 text-primary" : "border-border hover:border-primary/40"
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
                </>}
              </div>
              <div className="space-y-2">
                <Label htmlFor="maxAttempts">Maximum Attempts</Label>
                <Input
                  id="maxAttempts"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={maxAttempts}
                  onKeyDown={(e) => {
                    if (e.key.length === 1 && !/[0-9]/.test(e.key)) {
                      e.preventDefault();
                      setMaxAttemptsError("Only numeric values are allowed.");
                    }
                  }}
                  onPaste={(e) => {
                    const value = e.clipboardData.getData("text");
                    if (!/^\d+$/.test(value)) {
                      e.preventDefault();
                      setMaxAttemptsError("Only numeric values are allowed.");
                    }
                  }}
                  onChange={(e) => {
                    const value = e.target.value;
                    setMaxAttempts(value);
                    setMaxAttemptsError(value && !/^\d+$/.test(value) ? "Only numeric values are allowed." : "");
                  }}
                  placeholder="e.g. 3 (leave empty for unlimited)"
                />
                {maxAttemptsError && <p className="text-xs text-destructive" role="alert">{maxAttemptsError} Try entering a whole number.</p>}
                <p className="text-sm text-muted-foreground">Limit how many times each student can attempt this quiz. Leave empty for unlimited attempts.</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="scheduledAt">Schedule Start (optional)</Label>
                  <DateTimePicker
                    id="scheduledAt"
                    value={scheduledAt}
                    onChange={setScheduledAt}
                    placeholder="Start date & time"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="closesAt">Closes At (optional)</Label>
                  <DateTimePicker
                    id="closesAt"
                    value={closesAt}
                    onChange={setClosesAt}
                    placeholder="Close date & time"
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="resultsReleaseAt">Results Announcement (blank = instant)</Label>
                <DateTimePicker
                  id="resultsReleaseAt"
                  value={resultsReleaseAt}
                  onChange={setResultsReleaseAt}
                  placeholder="Instant (or pick release time)"
                />
              </div>
              <div className="flex flex-wrap gap-4 pt-1">
                <label className="flex items-center gap-2 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={negativeMarking}
                    onChange={(e) => setNegativeMarking(e.target.checked)}
                    className="h-4 w-4 accent-primary"
                  />
                  Enable negative marking
                </label>
                <label className="flex items-center gap-2 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={antiCheat}
                    onChange={(e) => setAntiCheat(e.target.checked)}
                    className="h-4 w-4 accent-primary"
                  />
                  Anti-cheat mode (fullscreen &amp; tab-switch monitor)
                </label>
              </div>
              <Button type="submit" disabled={!title.trim() || creating || Boolean(maxAttemptsError)} aria-label={maxAttemptsError || (!title.trim() ? "Enter a quiz title first" : "Continue to add questions")} className="w-full justify-center" size="lg">
                <span className="flex h-4 w-4 items-center justify-center">
                  {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
                </span>
                {creating ? "Creating..." : "Next: Add Questions"}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-xl space-y-5 animate-slide-up pb-28">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">2</span>
            <span className="text-xs font-display font-semibold uppercase tracking-wider text-primary">Step 2 of 2</span>
          </div>
          <h1 className="font-display text-2xl font-bold">Add Questions</h1>
          <p className="text-muted-foreground mt-1">Press Enter in any field to save a question</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setStep(1)}
            disabled={savingAll || publishing}
            aria-label="Back to quiz details"
          >
            <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
            Quiz details
          </Button>
          <Button variant="outline" size="sm" onClick={saveDraftAndExit} disabled={savingAll || publishing || !hasUnsavedQuestionChanges} aria-label={!hasUnsavedQuestionChanges ? "No unsaved question changes" : "Save the draft and exit"}>
            Save as Draft
          </Button>
          <Button size="sm" onClick={publishQuiz} disabled={questions.length === 0 || publishing || savingAll} aria-label={questions.length === 0 ? "Add at least one question before publishing" : invalidCount > 0 ? `${invalidCount} question(s) need attention before publishing` : "Publish quiz"}>
            {publishing && <Loader2 className="h-3 w-3 animate-spin" />}
            {publishing ? "Publishing…" : "Publish Quiz"}
          </Button>
        </div>
      </div>

      <button
        type="button"
        className="flex w-full items-center justify-between rounded-lg border border-border bg-card/50 px-3 py-2.5 text-left transition-colors hover:border-primary/50 hover:bg-card"
        aria-expanded={showAI}
        aria-controls="create-quiz-ai-generator"
        onClick={() => setShowAI((v) => !v)}
      >
        <span className="flex items-center gap-1.5 text-sm font-semibold">
          <Sparkles className="h-4 w-4 text-primary" /> Generate Questions with AI
        </span>
        <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform duration-200 ${showAI ? "rotate-180" : ""}`} />
      </button>

      {showAI && (
        <div id="create-quiz-ai-generator" className="animate-slide-up">
          <AIQuestionGeneratorCard
            onAppend={(generated) => setQuestions((prev) => [...prev, ...generated])}
            onClose={() => setShowAI(false)}
          />
        </div>
      )}

      {questions.map((question, index) => (
        <QuestionEditorCard
          key={question.clientId}
          question={question}
          index={index}
          onChange={(patch) => updateQuestion(question.clientId, patch)}
          onRemove={() => removeQuestion(question.clientId)}
          onSave={() => saveQuestion(question)}
          saving={savingIds.has(question.clientId)}
        />
      ))}

      <Button variant="outline" className="w-full border-dashed" onClick={addQuestion}>
        <PlusCircle className="mr-2 h-4 w-4" /> Add Question
      </Button>

      {questions.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
          <div className="mx-auto flex max-w-xl items-center justify-between gap-3 px-4 py-3">
            <div className="text-sm">
              <p className="font-display font-semibold">
                {unsavedCount > 0 ? `${unsavedCount} unsaved question${unsavedCount === 1 ? "" : "s"}` : "All questions saved"}
              </p>
              {invalidCount > 0 && (
                <p className="text-xs text-destructive">{invalidCount} question{invalidCount === 1 ? "" : "s"} need attention</p>
              )}
            </div>
            <span aria-label={!hasUnsavedQuestionChanges ? "All questions are already saved" : invalidCount > 0 ? `${invalidCount} question(s) need attention` : "Save all changes"}>
              <Button onClick={handleSaveAll} disabled={savingAll || !hasUnsavedQuestionChanges}>
                {savingAll ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                {savingAll ? "Saving…" : "Save all changes"}
              </Button>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
