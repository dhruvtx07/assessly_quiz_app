import { useState, type FormEvent } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Badge } from "../ui/badge";
import { api } from "../../lib/api";
import { toast } from "../../hooks/useToast";
import { assetUrl, MAX_UPLOAD_SIZE_BYTES, MAX_UPLOAD_SIZE_MB } from "../../lib/utils";
import { Trash2, PlusCircle, ImagePlus, Loader2, X, Sparkles, Check, RefreshCw } from "lucide-react";
import type { Question, QuestionType } from "../../types";

export interface DraftOption {
  text: string;
  isCorrect: boolean;
  imageUrl?: string | null;
}

export interface DraftQuestion {
  clientId: string;
  id?: string;
  type: QuestionType;
  section?: string;
  text: string;
  options: DraftOption[];
  correctAnswer: string;
  points: number;
  negativePoints?: number;
  imageUrl: string | null;
  saved: boolean;
}

const DEFAULT_MCQ_OPTIONS = (): DraftOption[] => [
  { text: "", isCorrect: true },
  { text: "", isCorrect: false },
  { text: "", isCorrect: false },
  { text: "", isCorrect: false },
];

const normalizeQuestionText = (value: string) =>
  value.toLowerCase().replace(/[^a-z0-9]+/g, "").trim();

export function createDraftQuestion(type: QuestionType = "MCQ"): DraftQuestion {
  return {
    clientId: crypto.randomUUID(),
    type,
    section: "",
    text: "",
    options: type === "TRUE_FALSE"
      ? [{ text: "True", isCorrect: true }, { text: "False", isCorrect: false }]
      : DEFAULT_MCQ_OPTIONS(),
    correctAnswer: "",
    points: 1,
    negativePoints: 0,
    imageUrl: null,
    saved: false,
  };
}

export function draftFromQuestion(question: Question): DraftQuestion {
  return {
    clientId: question.id,
    id: question.id,
    type: question.type,
    section: question.section ?? "",
    text: question.text,
    options: ((question.options as DraftOption[] | null) ?? []).map((option) => ({
      text: option.text,
      isCorrect: Boolean(option.isCorrect),
      imageUrl: option.imageUrl ?? null,
    })),
    correctAnswer: question.correctAnswer ?? "",
    points: question.points,
    negativePoints: question.negativePoints ?? 0,
    imageUrl: question.imageUrl ?? null,
    saved: true,
  };
}

const isTextAnswerType = (type: QuestionType) =>
  type === "FILL_BLANK" || type === "SHORT_ANSWER" || type === "NUMERIC";

/** Mirrors the server-side checks so invalid questions never reach the API. */
export function validateQuestion(question: DraftQuestion): string | null {
  if (!question.text.trim()) return "Question text is required";
  if (question.text.length > 5000) return "Question text must be 5,000 characters or fewer";
  if ((question.section ?? "").length > 120) return "Section must be 120 characters or fewer";
  if (!Number.isInteger(question.points) || question.points < 1) return "Points must be at least 1";

  if (isTextAnswerType(question.type)) {
    if (!question.correctAnswer.trim()) return "Enter the correct answer for this question";
    if (question.correctAnswer.length > 2000) return "Correct answer must be 2,000 characters or fewer";
    if (question.type === "NUMERIC" && Number.isNaN(Number(question.correctAnswer.trim()))) {
      return "Enter a valid number for Numeric question";
    }
    return null;
  }

  if (question.options.length < 2) return "Add at least 2 options";
  if (question.options.length > 10) return "A question can have at most 10 options";
  if (question.type === "TRUE_FALSE" && question.options.length !== 2) {
    return "True/False questions need exactly 2 options";
  }
  if (question.options.some((option) => !option.text.trim())) return "Every option needs text";
  if (question.options.some((option) => option.text.length > 2000)) return "Each option must be 2,000 characters or fewer";
  const correctCount = question.options.filter((option) => option.isCorrect).length;
  if (question.type === "MULTI_SELECT") {
    if (correctCount < 1) return "Mark at least one option as correct";
  } else if (correctCount !== 1) {
    return "Mark exactly one option as correct";
  }
  return null;
}

export function questionPayload(question: DraftQuestion): Record<string, unknown> {
  return {
    ...(question.id ? { id: question.id } : {}),
    type: question.type,
    section: question.section?.trim() || null,
    text: question.text.trim(),
    points: question.points,
    negativePoints: question.negativePoints ?? 0,
    imageUrl: question.imageUrl,
    options:
      isTextAnswerType(question.type)
        ? null
        : question.options.map((option) => ({
            text: option.text.trim(),
            isCorrect: option.isCorrect,
            ...(option.imageUrl ? { imageUrl: option.imageUrl } : {}),
          })),
    correctAnswer: isTextAnswerType(question.type) ? question.correctAnswer.trim() : null,
  };
}

interface QuestionEditorCardProps {
  question: DraftQuestion;
  index: number;
  onChange: (patch: Partial<DraftQuestion>) => void;
  onRemove: () => void;
  onSave: () => void;
  saving: boolean;
  disabled?: boolean;
}

export default function QuestionEditorCard({
  question,
  index,
  onChange,
  onRemove,
  onSave,
  saving,
  disabled = false,
}: QuestionEditorCardProps) {
  const [uploadingTarget, setUploadingTarget] = useState<string | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiAction, setAiAction] = useState<"rephrase" | "generate_answers" | "regenerate" | null>(null);
  const [aiPreview, setAiPreview] = useState<{
    text: string;
    options: DraftOption[];
    correctAnswer: string;
  } | null>(null);
  const [numericInputError, setNumericInputError] = useState<string | null>(null);
  const error = validateQuestion(question);
  const displayError = numericInputError || error;

  const runQuestionAI = async (action: "rephrase" | "generate_answers" | "regenerate") => {
    if (!question.text.trim()) {
      toast.error("Enter question text first");
      return;
    }
    setAiAction(action);
    setAiLoading(true);
    try {
      const res = await api.post<{
        question: {
          text: string;
          options?: Array<{ text: string; isCorrect: boolean }> | null;
          correctAnswer?: string | null;
        };
      }>("/ai/enhance-question", {
        action,
        question: {
          type: question.type,
          text: question.text,
          section: question.section || null,
          options: question.options.map((o) => ({ text: o.text, isCorrect: o.isCorrect })),
          correctAnswer: question.correctAnswer || null,
          points: question.points,
        },
      });
      const q = res.question;
      if (action === "rephrase" && normalizeQuestionText(q.text ?? "") === normalizeQuestionText(question.text)) {
        throw new Error("AI returned the same wording. Please try Rephrase again.");
      }
      setAiPreview({
        text: q.text ?? question.text,
        options:
          action === "rephrase"
            ? []
            : (q.options ?? []).map((o) => ({ text: o.text, isCorrect: Boolean(o.isCorrect), imageUrl: null })),
        correctAnswer: action === "rephrase" ? "" : (q.correctAnswer ?? ""),
      });
      setAiOpen(false);
    } catch (err) {
      const message = (err as Error).message;
      if (message.toLowerCase().includes("same wording") || message.toLowerCase().includes("unchanged question")) {
        toast.error("Rephrase unchanged", "The AI returned the original wording. Try Rephrase again.");
      } else {
        toast.error("AI request failed", message);
      }
    } finally {
      setAiLoading(false);
    }
  };

  const acceptAiPreview = () => {
    if (!aiPreview) return;
    if (aiAction === "rephrase" && normalizeQuestionText(aiPreview.text) === normalizeQuestionText(question.text)) {
      toast.error("Rephrase unchanged", "Please try Rephrase again for a different wording.");
      return;
    }
    onChange({
      text: aiPreview.text,
      ...(aiAction !== "rephrase" && aiPreview.options.length > 0 ? { options: aiPreview.options } : {}),
      ...(aiAction !== "rephrase" && isTextAnswerType(question.type) ? { correctAnswer: aiPreview.correctAnswer } : {}),
    });
    setAiPreview(null);
    setAiAction(null);
    toast.success("AI suggestion applied");
  };

  const changeType = (type: QuestionType) => {
    if (type === question.type) return;
    setNumericInputError(null);
    if (type === "TRUE_FALSE") {
      onChange({
        type,
        options: [{ text: "True", isCorrect: true }, { text: "False", isCorrect: false }],
      });
    } else if (type === "MCQ" || type === "MULTI_SELECT") {
      onChange({
        type,
        options: question.options.length >= 2 ? question.options : DEFAULT_MCQ_OPTIONS(),
      });
    } else {
      onChange({ type });
    }
  };

  const updateOption = (optionIndex: number, patch: Partial<DraftOption>) => {
    onChange({
      options: question.options.map((option, i) => {
        if (i !== optionIndex) return option;
        return { ...option, ...patch };
      }),
    });
  };

  const markCorrect = (optionIndex: number) => {
    if (question.type === "MULTI_SELECT") {
      onChange({
        options: question.options.map((option, i) =>
          i === optionIndex ? { ...option, isCorrect: !option.isCorrect } : option
        ),
      });
      return;
    }
    onChange({
      options: question.options.map((option, i) => ({ ...option, isCorrect: i === optionIndex })),
    });
  };

  const addOption = () => {
    if (question.options.length >= 10) return;
    onChange({ options: [...question.options, { text: "", isCorrect: false }] });
  };

  const removeOption = (optionIndex: number) => {
    if (question.options.length <= 2) return;
    const next = question.options.filter((_, i) => i !== optionIndex);
    if (!next.some((option) => option.isCorrect) && next.length > 0) {
      next[0] = { ...next[0], isCorrect: true };
    }
    onChange({ options: next });
  };

  const upload = async (file: File, target: "question" | number) => {
    if (file.size > MAX_UPLOAD_SIZE_BYTES) {
      toast.error(
        "Image too large",
        `Maximum upload size is ${MAX_UPLOAD_SIZE_MB} MB.`,
      );
      return;
    }
    const formData = new FormData();
    formData.append("image", file);
    setUploadingTarget(target === "question" ? "question" : `option-${target}`);
    try {
      const { url } = await api.upload<{ url: string }>("/upload", formData);
      if (target === "question") {
        onChange({ imageUrl: url });
      } else {
        updateOption(target, { imageUrl: url });
      }
    } catch (err) {
      toast.error("Failed to upload image", (err as Error).message);
    } finally {
      setUploadingTarget(null);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (error) return;
    onSave();
  };

  return (
    <fieldset disabled={disabled} className="min-w-0">
      <Card className={`relative overflow-hidden ${displayError && !question.saved ? "border-destructive/70 ring-1 ring-destructive/20" : !question.saved ? "border-amber-500/60 ring-1 ring-amber-500/15" : ""}`}>
      <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/30 to-transparent" />
      <CardHeader className="flex flex-wrap items-center justify-between gap-2 pb-3">
        <CardTitle className="text-sm font-display font-semibold uppercase tracking-wider text-muted-foreground">
          Question {index + 1}
        </CardTitle>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-primary"
            onClick={() => setAiOpen((v) => !v)}
            disabled={aiLoading}
          >
            {aiLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          </Button>
          <Badge variant={question.saved ? "success" : displayError ? "destructive" : "default"}>
            {question.saved ? "Saved" : displayError ? "Needs attention" : "Unsaved changes"}
          </Badge>
          <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={onRemove}>
            <Trash2 className="h-4 w-4 text-destructive" />
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {aiOpen && (
          <div className="mb-4 rounded-lg border border-primary/30 bg-primary/5 p-2.5 flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-primary mr-1 flex items-center gap-1">
              <Sparkles className="h-3.5 w-3.5" /> AI Assist:
            </span>
            <Button type="button" size="sm" variant="outline" className="h-7 text-xs" disabled={aiLoading} onClick={() => void runQuestionAI("rephrase")}>
              Rephrase
            </Button>
            <Button type="button" size="sm" variant="outline" className="h-7 text-xs" disabled={aiLoading} onClick={() => void runQuestionAI("generate_answers")}>
              Generate Answers
            </Button>
            <Button type="button" size="sm" variant="outline" className="h-7 text-xs" disabled={aiLoading} onClick={() => void runQuestionAI("regenerate")}>
              Regenerate Question
            </Button>
          </div>
        )}

        {aiPreview && (
          <div className="mb-4 rounded-lg border border-primary/40 bg-primary/5 p-3 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-primary uppercase tracking-wider text-[11px]">
                AI Suggestion ({aiAction?.replace("_", " ")})
              </span>
            </div>
            <p className="text-sm font-medium text-foreground">{aiPreview.text}</p>
            {aiPreview.options.length > 0 && (
              <ul className="space-y-0.5 pl-2">
                {aiPreview.options.map((opt, oi) => (
                  <li key={oi} className={opt.isCorrect ? "text-success font-medium" : "text-muted-foreground"}>
                    {opt.isCorrect ? "✓ " : "• "}
                    {opt.text}
                  </li>
                ))}
              </ul>
            )}
            {isTextAnswerType(question.type) && aiPreview.correctAnswer && (
              <p className="text-success font-medium">Answer: {aiPreview.correctAnswer}</p>
            )}
            <div className="flex justify-end gap-1.5 pt-1">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 text-xs gap-1"
                disabled={aiLoading}
                onClick={() => aiAction && void runQuestionAI(aiAction)}
              >
                {aiLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
                Regenerate
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 text-xs gap-1 text-destructive"
                disabled={aiLoading}
                onClick={() => {
                  setAiPreview(null);
                  setAiAction(null);
                }}
              >
                <X className="h-3 w-3" /> Decline
              </Button>
              <Button
                type="button"
                size="sm"
                className="h-7 text-xs gap-1"
                disabled={aiLoading}
                onClick={acceptAiPreview}
              >
                <Check className="h-3 w-3" /> Accept
              </Button>
            </div>
          </div>
        )}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
            {(
              [
                { value: "MCQ", label: "MCQ" },
                { value: "MULTI_SELECT", label: "Multi-Select" },
                { value: "TRUE_FALSE", label: "True/False" },
                { value: "FILL_BLANK", label: "Fill Blank" },
                { value: "SHORT_ANSWER", label: "Short Ans" },
                { value: "NUMERIC", label: "Numeric" },
              ] as Array<{ value: QuestionType; label: string }>
            ).map(({ value: type, label }) => (
              <button
                key={type}
                type="button"
                onClick={() => changeType(type)}
                className={`rounded-lg border px-2 py-1.5 text-xs font-display font-medium transition-colors ${
                  question.type === type
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border text-muted-foreground hover:border-primary/40"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="space-y-2">
            <Label>Section (optional)</Label>
            <Input
              value={question.section ?? ""}
              onChange={(e) => onChange({ section: e.target.value })}
              maxLength={120}
              placeholder="e.g. Algebra, Section A"
            />
          </div>

          <div className="space-y-2">
            <Label>Question Text</Label>
            <Input
              value={question.text}
              onChange={(e) => onChange({ text: e.target.value })}
              maxLength={5000}
              placeholder="Enter question…"
            />
          </div>

          <div>
            {question.imageUrl ? (
              <div className="relative inline-block">
                <img src={assetUrl(question.imageUrl)} alt="" className="max-h-32 rounded-lg border border-border" />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="absolute top-1 right-1 h-7 w-7 bg-background/80"
                  onClick={() => onChange({ imageUrl: null })}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            ) : (
              <label className="flex w-fit cursor-pointer items-center gap-2 rounded-lg border border-dashed border-border p-3 text-sm text-muted-foreground hover:bg-accent/60 transition-colors">
                {uploadingTarget === "question" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ImagePlus className="h-4 w-4" />
                )}
                Add question image (optional)
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => e.target.files?.[0] && upload(e.target.files[0], "question")}
                />
              </label>
            )}
          </div>

          {(question.type === "MCQ" || question.type === "MULTI_SELECT" || question.type === "TRUE_FALSE") && (
            <div className="space-y-2">
              <Label>
                {question.type === "MULTI_SELECT"
                  ? "Options - check all correct answers"
                  : "Options - click the radio to mark the correct one"}
              </Label>
              {question.options.map((option, optionIndex) => (
                <div key={optionIndex} className="rounded-lg border border-border/70 p-2 space-y-2">
                  <div className="flex items-center gap-2">
                    <input
                      type={question.type === "MULTI_SELECT" ? "checkbox" : "radio"}
                      name={`correct-${question.clientId}`}
                      checked={option.isCorrect}
                      onChange={() => markCorrect(optionIndex)}
                      className="h-4 w-4 accent-primary"
                    />
                    <Input
                      className="min-w-0 flex-1"
                      value={option.text}
                      onChange={(e) => updateOption(optionIndex, { text: e.target.value })}
                      maxLength={2000}
                      placeholder={`Option ${optionIndex + 1}`}
                      disabled={question.type === "TRUE_FALSE"}
                    />
                    {(question.type === "MCQ" || question.type === "MULTI_SELECT") && (
                      <>
                        <label className="cursor-pointer text-muted-foreground hover:text-foreground" aria-label="Add option image">
                          {uploadingTarget === `option-${optionIndex}` ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <ImagePlus className="h-4 w-4" />
                          )}
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) void upload(file, optionIndex);
                            }}
                          />
                        </label>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 shrink-0"
                          onClick={() => removeOption(optionIndex)}
                          disabled={question.options.length <= 2}
                          aria-label={question.options.length <= 2 ? "At least 2 options are required" : "Remove option"}
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </>
                    )}
                  </div>
                  {option.imageUrl && (
                    <div className="relative inline-block ml-6">
                      <img src={assetUrl(option.imageUrl)} alt="" className="h-16 rounded-lg border border-border object-cover" />
                      <button
                        type="button"
                        onClick={() => updateOption(optionIndex, { imageUrl: null })}
                        className="absolute -top-1.5 -right-1.5 rounded-full bg-destructive p-0.5 text-white"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
              {(question.type === "MCQ" || question.type === "MULTI_SELECT") && question.options.length < 10 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-full border-dashed"
                  onClick={addOption}
                >
                  <PlusCircle className="mr-2 h-4 w-4" /> Add option
                </Button>
              )}
            </div>
          )}

          {isTextAnswerType(question.type) && (
            <div className="space-y-2">
              <Label>Correct Answer *</Label>
              <Input
                type="text"
                inputMode={question.type === "NUMERIC" ? "decimal" : "text"}
                pattern={question.type === "NUMERIC" ? "-?[0-9]*([.][0-9]+)?" : undefined}
                value={question.correctAnswer}
                onKeyDown={(e) => {
                  if (question.type !== "NUMERIC") return;
                  if (e.key.length === 1 && !/[0-9.-]/.test(e.key)) {
                    e.preventDefault();
                    setNumericInputError("Enter a valid number. Letters are not allowed.");
                  }
                  if (e.key === "." && question.correctAnswer.includes(".")) e.preventDefault();
                  if (e.key === "-" && question.correctAnswer.length > 0) e.preventDefault();
                }}
                onPaste={(e) => {
                  if (question.type !== "NUMERIC") return;
                  const value = e.clipboardData.getData("text");
                  if (!/^-?\d*\.?\d+$/.test(value)) {
                    e.preventDefault();
                    setNumericInputError("Enter a valid number. Letters are not allowed.");
                  }
                }}
                onChange={(e) => {
                  setNumericInputError(null);
                  onChange({ correctAnswer: e.target.value });
                }}
                placeholder={question.type === "NUMERIC" ? "Enter numeric answer" : "Type the correct answer"}
                maxLength={2000}
              />
            </div>
          )}

          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2">
              <Label>Points</Label>
              <Input
                type="number"
                value={question.points}
                onChange={(e) => onChange({ points: Number(e.target.value) })}
                min={1}
                className="w-20"
              />
            </div>
            <div className="flex items-center gap-2">
              <Label className="text-muted-foreground">Negative pts</Label>
              <Input
                type="number"
                value={question.negativePoints ?? 0}
                onChange={(e) => onChange({ negativePoints: Math.max(0, Number(e.target.value)) })}
                min={0}
                step="0.25"
                className="w-24"
              />
            </div>
          </div>

          {displayError && !question.saved && (
            <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive" role="alert">
              Needs attention: {displayError}
            </p>
          )}

          <span
            className="block"
          >
            <Button
              type="submit"
              variant="outline"
              className="w-full"
              disabled={saving || disabled || Boolean(displayError) || question.saved}
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {saving ? "Saving…" : question.saved ? "Update Question" : "Save Question"}
            </Button>
          </span>
        </form>
      </CardContent>
      </Card>
    </fieldset>
  );
}
