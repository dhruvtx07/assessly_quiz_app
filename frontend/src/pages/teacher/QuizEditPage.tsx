import { useEffect, useRef, useState, type FormEvent } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useQuizStore } from "../../stores/quizStore";
import { api } from "../../lib/api";
import { cache } from "../../lib/cache";
import { Card, CardContent } from "../../components/ui/card";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { DateTimePicker } from "../../components/ui/datetime-picker";
import LoadingSpinner from "../../components/common/LoadingSpinner";
import ConfirmDialog from "../../components/common/ConfirmDialog";
import ShareButton from "../../components/share/ShareButton";
import QuestionEditorCard, {
  createDraftQuestion,
  draftFromQuestion,
  questionPayload,
  validateQuestion,
  type DraftQuestion,
} from "../../components/teacher/QuestionEditorCard";
import AIQuestionGeneratorCard from "../../components/teacher/AIQuestionGeneratorCard";
import { Trash2, Save, PlusCircle, Loader2, Lock, Sparkles, Mail, RefreshCw, ChevronDown } from "lucide-react";
import { toast } from "../../hooks/useToast";
import type { AnswerReveal, Question, QuizMode, TimerType } from "../../types";
import { aiFrontendConfig } from "../../config/ai";

function toLocalDateTimeInput(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const REVEAL_OPTIONS: Array<{ value: AnswerReveal; label: string; description: string }> = [
  { value: "DURING_ATTEMPT", label: "During attempt", description: "Show right/wrong right after each answer" },
  { value: "AFTER_SUBMIT", label: "After submit", description: "Reveal answers on the results screen" },
  { value: "NEVER", label: "Never", description: "Only show the score, never the answers" },
];

export default function QuizEditPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { currentQuiz, fetchQuiz, updateQuiz, deleteQuiz, clearCurrent } = useQuizStore();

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

  // AI Question Generator state
  const [showAI, setShowAI] = useState(false);
  const [aiTopic, setAiTopic] = useState("");
  const [aiCount, setAiCount] = useState(5);
  const [aiDifficulty, setAiDifficulty] = useState<"easy" | "medium" | "hard">("medium");
  const [aiProvider, setAiProvider] = useState<"gemini" | "openai">(aiFrontendConfig.provider);
  const [aiKey, setAiKey] = useState("");
  const [aiGenerating, setAiGenerating] = useState(false);

  // Email Invites state
  const [showInvites, setShowInvites] = useState(false);
  const [inviteEmails, setInviteEmails] = useState("");
  const [inviteExpiry, setInviteExpiry] = useState("");
  const [sendingInvites, setSendingInvites] = useState(false);
  const [invitesList, setInvitesList] = useState<
    Array<{
      id: string;
      email: string;
      sentAt: string;
      expiresAt: string | null;
      openedAt: string | null;
      isExpired: boolean;
      attempted: boolean;
      attemptedAt: string | null;
      score: number | null;
      totalPoints: number | null;
      percentage: number | null;
    }>
  >([]);
  const [questions, setQuestions] = useState<DraftQuestion[]>([]);
  const [hydratedQuizId, setHydratedQuizId] = useState<string | null>(null);
  const hydratedRef = useRef<string | null>(null);

  const [savingAll, setSavingAll] = useState(false);
  const [savingIds, setSavingIds] = useState<Set<string>>(new Set());
  const [metaSaving, setMetaSaving] = useState(false);
  const [deleteQuizOpen, setDeleteQuizOpen] = useState(false);
  const [publishConfirmOpen, setPublishConfirmOpen] = useState(false);
  const [deleteQuestionId, setDeleteQuestionId] = useState<string | null>(null);

  useEffect(() => {
    if (id) fetchQuiz(id);
    return () => clearCurrent();
  }, [id, fetchQuiz, clearCurrent]);

  // Hydrate the editor once per quiz. Later store updates (background
  // revalidation, metadata saves) must not wipe unsaved edits.
  useEffect(() => {
    if (!currentQuiz || hydratedRef.current === currentQuiz.id) return;
    hydratedRef.current = currentQuiz.id;
    setHydratedQuizId(currentQuiz.id);
    setTitle(currentQuiz.title);
    setDescription(currentQuiz.description || "");
    setCategory(currentQuiz.category || "");
    setTimerType(currentQuiz.timerType);
    setTimerSeconds(currentQuiz.timerSeconds || 60);
    setRevealAnswers(currentQuiz.revealAnswers ?? "AFTER_SUBMIT");
    setQuizMode(aiFrontendConfig.enableQuizModeSelection ? (currentQuiz.quizMode ?? "BOTH") : "BOTH");
    setMaxAttempts(currentQuiz.maxAttempts != null ? String(currentQuiz.maxAttempts) : "");
    setMaxAttemptsError("");
    setScheduledAt(toLocalDateTimeInput(currentQuiz.scheduledAt));
    setClosesAt(toLocalDateTimeInput(currentQuiz.closesAt));
    setResultsReleaseAt(toLocalDateTimeInput(currentQuiz.resultsReleaseAt));
    setNegativeMarking(Boolean(currentQuiz.negativeMarking));
    setAntiCheat(Boolean(currentQuiz.antiCheat));
    setQuestions((currentQuiz.questions || []).map(draftFromQuestion));
  }, [currentQuiz]);

  const invalidCount = questions.filter((question) => validateQuestion(question) !== null).length;
  const unsavedCount = questions.filter((question) => !question.saved).length;
  const normalized = (value: string) => (value ? new Date(value).toISOString() : null);
  const metaDirty = Boolean(currentQuiz && JSON.stringify({ title: title.trim(), description: description || null, category: category || null, timerType, timerSeconds: timerType !== "NONE" ? timerSeconds : null, revealAnswers, quizMode, maxAttempts: maxAttempts ? Number(maxAttempts) : null, scheduledAt: normalized(scheduledAt), closesAt: normalized(closesAt), resultsReleaseAt: normalized(resultsReleaseAt), negativeMarking, antiCheat }) !== JSON.stringify({ title: currentQuiz.title, description: currentQuiz.description || null, category: currentQuiz.category || null, timerType: currentQuiz.timerType, timerSeconds: currentQuiz.timerType !== "NONE" ? currentQuiz.timerSeconds ?? null : null, revealAnswers: currentQuiz.revealAnswers ?? "AFTER_SUBMIT", quizMode: currentQuiz.quizMode ?? "BOTH", maxAttempts: currentQuiz.maxAttempts ?? null, scheduledAt: currentQuiz.scheduledAt ? new Date(currentQuiz.scheduledAt).toISOString() : null, closesAt: currentQuiz.closesAt ? new Date(currentQuiz.closesAt).toISOString() : null, resultsReleaseAt: currentQuiz.resultsReleaseAt ? new Date(currentQuiz.resultsReleaseAt).toISOString() : null, negativeMarking: Boolean(currentQuiz.negativeMarking), antiCheat: Boolean(currentQuiz.antiCheat) }));
  const hasUnsavedChanges = metaDirty || unsavedCount > 0;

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
    toast.success("Question removed", "Save the quiz to apply the change.");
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
    if (!id) return;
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
        const created = await api.post<Question>(`/${id}/questions`, questionPayload(question));
        setQuestions((prev) =>
          prev.map((item) =>
            item.clientId === question.clientId
              ? { ...item, id: created.id, saved: true }
              : item,
          ),
        );
      }
      cache.invalidate(`quiz:${id}`);
      cache.invalidatePrefix("quizzes:list");
      cache.invalidatePrefix("quizzes:student:");
      toast.success("Question saved");
    } catch (err) {
      toast.error("Failed to save question", (err as Error).message);
    } finally {
      setSaving(question.clientId, false);
    }
  };

  /** Persist metadata + the full question list. Returns true on success. */
  const saveAll = async (): Promise<boolean> => {
    if (!id) return false;
    if (maxAttemptsError) {
      toast.error("Maximum attempts is invalid", maxAttemptsError);
      return false;
    }

    const invalidIndex = questions.findIndex((question) => validateQuestion(question) !== null);
    if (invalidIndex >= 0) {
      toast.error("Please check the issues before saving", "The highlighted questions need attention.");
      return false;
    }

    setSavingAll(true);
    try {
      const updated = await updateQuiz(id, {
        title: title.trim(),
        description: description || null,
        category: category || null,
        timerType,
        timerSeconds: timerType !== "NONE" ? timerSeconds : null,
        quizMode,
        revealAnswers,
        maxAttempts: maxAttempts ? Number(maxAttempts) : null,
        scheduledAt: scheduledAt ? new Date(scheduledAt).toISOString() : null,
        closesAt: closesAt ? new Date(closesAt).toISOString() : null,
        resultsReleaseAt: resultsReleaseAt ? new Date(resultsReleaseAt).toISOString() : null,
        negativeMarking,
        antiCheat,
      });

      if (questions.length > 0) {
        const saved = await api.put<Question[]>(`/${id}/questions`, {
          questions: questions.map(questionPayload),
        });
        setQuestions((prev) =>
          prev.map((question, index) => ({
            ...question,
            id: saved[index]?.id ?? question.id,
            saved: true,
          })),
        );
      } else if ((updated.questions?.length ?? 0) > 0) {
        // Saving an empty question list deletes every question; the server
        // rejects that if any of them already has answers.
        await api.put<Question[]>(`/${id}/questions`, { questions: [] });
      }

      cache.invalidate(`quiz:${id}`);
      cache.invalidatePrefix("quizzes:list");
      cache.invalidatePrefix("quizzes:student:");
      return true;
    } catch (err) {
      toast.error("Failed to save quiz", (err as Error).message);
      return false;
    } finally {
      setSavingAll(false);
    }
  };

  const handleSaveAll = async () => {
    if (currentQuiz?.isLocked || !hasUnsavedChanges) return;
    const ok = await saveAll();
    if (ok) toast.success("All changes saved");
  };

  /** Metadata-only save (does not touch questions). */
  const handleSaveMeta = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!id || currentQuiz?.isLocked || !metaDirty || maxAttemptsError) {
      if (maxAttemptsError) toast.error("Maximum attempts is invalid", maxAttemptsError);
      return;
    }
    setMetaSaving(true);
    try {
      await updateQuiz(id, {
        title: title.trim(),
        description: description || null,
        category: category || null,
        timerType,
        timerSeconds: timerType !== "NONE" ? timerSeconds : null,
        quizMode,
        revealAnswers,
        maxAttempts: maxAttempts ? Number(maxAttempts) : null,
        scheduledAt: scheduledAt ? new Date(scheduledAt).toISOString() : null,
        closesAt: closesAt ? new Date(closesAt).toISOString() : null,
        resultsReleaseAt: resultsReleaseAt ? new Date(resultsReleaseAt).toISOString() : null,
        negativeMarking,
        antiCheat,
      });
      toast.success("Quiz details saved");
    } catch (err) {
      toast.error("Failed to save quiz details", (err as Error).message);
    } finally {
      setMetaSaving(false);
    }
  };

  const handleDeleteQuiz = async () => {
    if (!id) return;
    await deleteQuiz(id);
    toast.success("Quiz deleted");
    navigate("/teacher/quizzes");
  };

  const togglePublish = async () => {
    if (!id || !currentQuiz) return;
    if (currentQuiz.isPublished || (currentQuiz.isLocked && !currentQuiz.isPublished)) {
      setPublishConfirmOpen(true);
      return;
    }
    await publishNow();
  };

  const publishNow = async () => {
    if (!id || !currentQuiz) return;
    if (!currentQuiz.isPublished && !currentQuiz.isLocked) {
      const saved = await saveAll();
      if (!saved) return;
    }
    setMetaSaving(true);
    try {
      await updateQuiz(id, { isPublished: !currentQuiz.isPublished });
      toast.success(currentQuiz.isPublished ? "Quiz unpublished" : "Quiz published!");
    } catch (err) {
      toast.error("Failed to update quiz", (err as Error).message);
    } finally {
      setMetaSaving(false);
    }
  };

  const responsesPaused = Boolean(currentQuiz?.closesAt && new Date(currentQuiz.closesAt).getTime() <= Date.now());
  const toggleResponses = async () => {
    if (!id || !currentQuiz) return;
    const next = responsesPaused ? null : new Date().toISOString();
    try {
      await updateQuiz(id, { closesAt: next });
      setClosesAt(toLocalDateTimeInput(next));
      toast.success(responsesPaused ? "Responses resumed" : "Responses paused");
    } catch (err) {
      toast.error("Failed to update responses", (err as Error).message);
    }
  };

  const handleGenerateAI = async (e: FormEvent) => {
    e.preventDefault();
    if (!aiTopic.trim()) return;
    setAiGenerating(true);
    try {
      const data = await api.post<{
        questions: Array<{
          type: DraftQuestion["type"];
          section?: string | null;
          text: string;
          options?: Array<{ text: string; isCorrect: boolean }> | null;
          correctAnswer?: string | null;
          points: number;
        }>;
      }>("/ai/generate-questions", {
        topic: aiTopic.trim(),
        count: aiCount,
        difficulty: aiDifficulty,
        provider: aiProvider,
        ...(aiFrontendConfig.enableBYOK && aiKey.trim() ? { apiKey: aiKey.trim() } : {}),
      });
      const generated: DraftQuestion[] = (data.questions ?? []).map((q) => ({
        clientId: crypto.randomUUID(),
        type: q.type || "MCQ",
        section: q.section ?? "",
        text: q.text,
        options: (q.options ?? []).map((o) => ({ text: o.text, isCorrect: Boolean(o.isCorrect), imageUrl: null })),
        correctAnswer: q.correctAnswer ?? "",
        points: q.points || 1,
        negativePoints: 0,
        imageUrl: null,
        saved: false,
      }));
      setQuestions((prev) => [...prev, ...generated]);
      toast.success(`Added ${generated.length} AI-generated questions`, "Click 'Save all changes' to persist them.");
      setShowAI(false);
    } catch (err) {
      toast.error("AI generation failed", (err as Error).message);
    } finally {
      setAiGenerating(false);
    }
  };

  const loadInvites = async () => {
    if (!id) return;
    try {
      const list = await api.get<typeof invitesList>(`/quizzes/${id}/invites`);
      setInvitesList(list);
    } catch {
      // ignore
    }
  };

  const handleSendInvites = async (e: FormEvent) => {
    e.preventDefault();
    if (!id) return;
    const emails = inviteEmails
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (emails.length === 0) return;
    setSendingInvites(true);
    try {
      await api.post(`/quizzes/${id}/invites`, {
        emails,
        expiresAt: inviteExpiry ? new Date(inviteExpiry).toISOString() : null,
      });
      toast.success(`Sent ${emails.length} invite(s)`);
      setInviteEmails("");
      await loadInvites();
    } catch (err) {
      toast.error("Failed to send invites", (err as Error).message);
    } finally {
      setSendingInvites(false);
    }
  };

  if (!currentQuiz || hydratedQuizId !== currentQuiz.id) return <LoadingSpinner className="mt-20" />;

  const isLocked = Boolean(currentQuiz.isLocked);

  return (
    <div className="mx-auto max-w-xl space-y-5 animate-slide-up pb-28">
      {isLocked && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 flex items-start gap-3 text-sm">
          <Lock className="h-5 w-5 text-amber-500 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-amber-400">Quiz is Locked</p>
            <p className="text-muted-foreground text-xs mt-0.5">
              Structural quiz editing is disabled after the quiz has started. Publishing, pausing or resuming new responses, and deletion remain available with confirmation.
            </p>
          </div>
        </div>
      )}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <Save className="h-4 w-4 text-primary" />
            <span className="text-xs font-display font-semibold uppercase tracking-wider text-primary">
              Edit Quiz
            </span>
          </div>
          <h1 className="font-display text-2xl font-bold truncate">{currentQuiz.title}</h1>
          <p className="text-muted-foreground mt-1">Press Enter in any field to save a question</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
          <ShareButton
            kind="quiz"
            id={currentQuiz.id}
            iconOnly
            disabled={!currentQuiz.isPublished}
            aria-label={currentQuiz.isPublished ? "Copy share link" : "Publish the quiz before sharing"}
          />
          <Button variant="outline" size="sm" onClick={togglePublish} disabled={savingAll || metaSaving}>
            {currentQuiz.isPublished ? "Unpublish" : "Publish"}
          </Button>
          <Button variant="outline" size="sm" onClick={toggleResponses}>
            {responsesPaused ? "Resume responses" : "Pause responses"}
          </Button>
          <Button
            variant="destructive"
            size="icon"
            className="h-9 w-9"
            onClick={() => setDeleteQuizOpen(true)}
            aria-label="Delete quiz"
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <Card>
        <CardContent className="pt-6">
          <form onSubmit={handleSaveMeta} className="space-y-5">
            <fieldset disabled={isLocked} className="space-y-5 min-w-0">
            <div className="space-y-2">
              <Label htmlFor="quiz-title">Title</Label>
              <Input
                id="quiz-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={200}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="quiz-desc">Description</Label>
              <Input
                id="quiz-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={10000}
                placeholder="Optional description"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="quiz-cat">Category</Label>
              <Input
                id="quiz-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                maxLength={120}
                placeholder="e.g. Mathematics"
              />
            </div>
            <div className="space-y-2">
              <Label>Timer Type</Label>
              <div className="grid grid-cols-3 gap-2">
                {(["NONE", "PER_QUIZ", "PER_QUESTION"] as TimerType[]).map((type) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() => setTimerType(type)}
                    className={`rounded-lg border-2 p-2 sm:p-3 text-center text-xs sm:text-sm font-display font-medium transition-colors ${
                      timerType === type
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border hover:border-primary/40"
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
                    <span className="block text-xs text-muted-foreground mt-0.5">
                      {option.description}
                    </span>
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="quiz-max-attempts">Maximum Attempts</Label>
              <Input
                id="quiz-max-attempts"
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
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="edit-scheduledAt">Schedule Start (optional)</Label>
                <DateTimePicker
                  id="edit-scheduledAt"
                  value={scheduledAt}
                  onChange={setScheduledAt}
                  placeholder="Start date & time"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-closesAt">Closes At (optional)</Label>
                <DateTimePicker
                  id="edit-closesAt"
                  value={closesAt}
                  onChange={setClosesAt}
                  placeholder="Close date & time"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-resultsReleaseAt">Results Announcement (blank = instant)</Label>
              <DateTimePicker
                id="edit-resultsReleaseAt"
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
            <Button type="submit" variant="outline" className="w-full" disabled={!title.trim() || metaSaving || isLocked || !metaDirty || Boolean(maxAttemptsError)} aria-label={isLocked ? "Quiz is locked" : maxAttemptsError ? maxAttemptsError : !metaDirty ? "No quiz detail changes to save" : "Save quiz details"}>
              {metaSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
              {metaSaving ? "Saving…" : "Save Quiz Details"}
            </Button>
            </fieldset>
          </form>
        </CardContent>
      </Card>

      {/* Expandable tools */}
      <div className="space-y-2">
        <button
          type="button"
          className="flex w-full items-center justify-between rounded-lg border border-border bg-card/50 px-3 py-2.5 text-left transition-colors hover:border-primary/50 hover:bg-card disabled:cursor-not-allowed disabled:opacity-60"
          disabled={isLocked}
          aria-expanded={showAI}
          aria-controls="quiz-ai-generator"
          onClick={() => setShowAI((v) => !v)}
        >
          <span className="flex items-center gap-1.5 text-sm font-semibold">
            <Sparkles className="h-4 w-4 text-primary" /> Generate Questions with AI
          </span>
          <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform duration-200 ${showAI ? "rotate-180" : ""}`} />
        </button>
      </div>

      {showAI && (
        <div id="quiz-ai-generator" className="animate-slide-up">
          <AIQuestionGeneratorCard
            onAppend={(generated) => setQuestions((prev) => [...prev, ...generated])}
            onClose={() => setShowAI(false)}
          />
        </div>
      )}

      <button
        type="button"
        className="flex w-full items-center justify-between rounded-lg border border-border bg-card/50 px-3 py-2.5 text-left transition-colors hover:border-primary/50 hover:bg-card"
        aria-expanded={showInvites}
        aria-controls="quiz-email-invites"
        onClick={() => {
          const next = !showInvites;
          setShowInvites(next);
          if (next) void loadInvites();
        }}
      >
        <span className="flex items-center gap-1.5 text-sm font-semibold">
          <Mail className="h-4 w-4 text-primary" /> Email Invites &amp; Stats
        </span>
        <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform duration-200 ${showInvites ? "rotate-180" : ""}`} />
      </button>

      {showInvites && (
        <div id="quiz-email-invites" className="animate-slide-up">
          <Card>
            <CardContent className="pt-5 space-y-4">
            <form onSubmit={handleSendInvites} className="space-y-3">
              <span className="font-semibold text-sm flex items-center gap-1.5">
                <Mail className="h-4 w-4 text-primary" /> Send Test via Email
              </span>
              <Input
                value={inviteEmails}
                onChange={(e) => setInviteEmails(e.target.value)}
                placeholder="student1@example.com, student2@example.com"
                required
              />
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">Invite Expiry (optional)</Label>
                <DateTimePicker
                  value={inviteExpiry}
                  onChange={setInviteExpiry}
                  placeholder="No expiry (or pick date & time)"
                />
              </div>
              <Button type="submit" size="sm" disabled={sendingInvites} className="w-full">
                {sendingInvites ? "Sending…" : "Send Email Invites"}
              </Button>
            </form>

            {invitesList.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-border">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Invite Stats ({invitesList.length})
                  </p>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-6 px-2 text-xs"
                    onClick={() => void loadInvites()}
                  >
                    <RefreshCw className="mr-1 h-3 w-3" /> Refresh
                  </Button>
                </div>
                <div className="space-y-1.5 max-h-48 overflow-y-auto text-xs">
                  {invitesList.map((inv) => (
                    <div key={inv.id} className="flex items-center justify-between rounded-md border border-border/60 p-2">
                      <div>
                        <p className="font-medium">{inv.email}</p>
                        <p className="text-muted-foreground">
                          Sent {new Date(inv.sentAt).toLocaleString()}
                          {" · "}
                          {inv.expiresAt
                            ? inv.isExpired
                              ? "Expired"
                              : `Expires ${new Date(inv.expiresAt).toLocaleString()}`
                            : "No expiry"}
                        </p>
                      </div>
                      <div className="text-right">
                        {inv.attempted ? (
                          <span className="text-success font-medium">
                            Attempted · {inv.score}/{inv.totalPoints} ({Math.round(inv.percentage ?? 0)}%)
                          </span>
                        ) : inv.openedAt ? (
                          <span className="text-primary font-medium">Opened</span>
                        ) : inv.isExpired ? (
                          <span className="text-destructive font-medium">Expired</span>
                        ) : (
                          <span className="text-muted-foreground">Pending</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            </CardContent>
          </Card>
        </div>
      )}

      <div>
        <p className="text-xs font-display font-semibold uppercase tracking-wider text-muted-foreground mb-3">
          Questions ({questions.length})
        </p>
        <div className="question-editor-list space-y-4">
          {questions.map((question, index) => (
            <QuestionEditorCard
              key={question.clientId}
              question={question}
              index={index}
              onChange={(patch) => updateQuestion(question.clientId, patch)}
              onRemove={() => setDeleteQuestionId(question.clientId)}
              onSave={() => saveQuestion(question)}
              saving={savingIds.has(question.clientId)}
              disabled={isLocked}
            />
          ))}

          <Button variant="outline" className="w-full border-dashed" onClick={addQuestion} disabled={isLocked}>
            <PlusCircle className="mr-2 h-4 w-4" /> Add Question
          </Button>
        </div>
      </div>

      {questions.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
          <div className="mx-auto flex max-w-xl items-center justify-between gap-3 px-4 py-3">
            <div className="text-sm">
              <p className="font-display font-semibold">
                {unsavedCount > 0
                  ? `${unsavedCount} unsaved question${unsavedCount === 1 ? "" : "s"}`
                  : "All questions saved"}
              </p>
              {invalidCount > 0 && (
                <p className="text-xs text-destructive">
                  {invalidCount} question{invalidCount === 1 ? "" : "s"} need attention
                </p>
              )}
            </div>
            <span aria-label={isLocked ? "Quiz is locked" : !hasUnsavedChanges ? "There are no unsaved changes" : invalidCount > 0 ? `${invalidCount} question(s) need attention` : "Save all changes"}>
              <Button onClick={handleSaveAll} disabled={savingAll || metaSaving || isLocked || !hasUnsavedChanges}>
                {savingAll ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                {savingAll ? "Saving…" : "Save all changes"}
              </Button>
            </span>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={publishConfirmOpen}
        onOpenChange={setPublishConfirmOpen}
        title={currentQuiz?.isPublished ? "Unpublish quiz?" : "Republish locked quiz?"}
        description={currentQuiz?.isPublished ? "This quiz will no longer be available to students until it is published again." : "This quiz has already started or has attempts. Structural editing will remain locked. Do you want to publish it anyway?"}
        confirmLabel={currentQuiz?.isPublished ? "Unpublish quiz" : "Publish anyway"}
        variant="default"
        onConfirm={() => void publishNow()}
      />
      <ConfirmDialog
        open={deleteQuizOpen}
        onOpenChange={setDeleteQuizOpen}
        title="Delete Quiz"
        description="This will permanently delete the quiz and all its questions. This action cannot be undone."
        confirmLabel="Delete Quiz"
        onConfirm={handleDeleteQuiz}
      />
      <ConfirmDialog
        open={deleteQuestionId !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteQuestionId(null);
        }}
        title="Remove Question"
        description="This question will be removed when you save the quiz. This cannot be undone after saving."
        confirmLabel="Remove Question"
        onConfirm={() => {
          if (deleteQuestionId) removeQuestion(deleteQuestionId);
          setDeleteQuestionId(null);
        }}
      />
    </div>
  );
}
