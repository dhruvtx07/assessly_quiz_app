import { useState, type FormEvent } from "react";
import { Card, CardContent, CardHeader } from "../ui/card";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Badge } from "../ui/badge";
import OptionButton from "./OptionButton";
import { CheckCircle2, XCircle } from "lucide-react";
import type { Question } from "../../types";
import { cn, assetUrl } from "../../lib/utils";

interface AnswerPayload {
  questionId: string;
  selectedOption?: number | number[] | null;
  textAnswer?: string;
  imageUrl?: string | null;
}

interface QuestionCardProps {
  question: Question;
  index: number;
  total: number;
  onAnswer: (payload: AnswerPayload) => void;
  onSkip?: () => void;
  showResult?: boolean;
  isCorrect?: boolean;
  disabled?: boolean;
  /** Previously submitted answer for this question, restored when revisiting. */
  answer?: {
    selectedOption?: number | number[] | null;
    textAnswer?: string | null;
    imageUrl?: string | null;
  } | null;
}

export default function QuestionCard({
  question,
  index,
  total,
  onAnswer,
  onSkip,
  showResult = false,
  isCorrect = false,
  disabled = false,
  answer = null,
}: QuestionCardProps) {
  const [selectedOption, setSelectedOption] = useState<number | null>(() =>
    typeof answer?.selectedOption === "number" ? answer.selectedOption : null,
  );
  const [selectedOptions, setSelectedOptions] = useState<number[]>(() =>
    Array.isArray(answer?.selectedOption) ? answer.selectedOption : [],
  );
  const [textAnswer, setTextAnswer] = useState(() => answer?.textAnswer ?? "");
  const [numericInputError, setNumericInputError] = useState<string | null>(null);

  const isTextType =
    question.type === "FILL_BLANK" ||
    question.type === "SHORT_ANSWER" ||
    question.type === "NUMERIC";

  const submitDisabled =
    disabled ||
    (isTextType
      ? !textAnswer.trim() || (question.type === "NUMERIC" && (Boolean(numericInputError) || Number.isNaN(Number(textAnswer.trim()))))
      : question.type === "MULTI_SELECT"
        ? selectedOptions.length === 0
        : selectedOption === null);

  const toggleMultiOption = (idx: number) => {
    if (disabled || showResult) return;
    setSelectedOptions((prev) =>
      prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx],
    );
  };

  const handleSubmit = (event?: FormEvent) => {
    event?.preventDefault();
    if (submitDisabled || showResult) return;
    if (isTextType) {
      onAnswer({
        questionId: question.id,
        textAnswer: textAnswer.trim(),
      });
    } else if (question.type === "MULTI_SELECT") {
      onAnswer({
        questionId: question.id,
        selectedOption: selectedOptions,
      });
    } else {
      onAnswer({
        questionId: question.id,
        selectedOption,
      });
    }
  };

  const typeLabel: Record<string, string> = {
    MCQ: "Multiple Choice",
    MULTI_SELECT: "Multi-Select",
    TRUE_FALSE: "True / False",
    FILL_BLANK: "Fill in the Blank",
    SHORT_ANSWER: "Short Answer",
    NUMERIC: "Numeric",
  };

  return (
    <Card className="w-full max-w-2xl mx-auto border-border">
      <CardHeader className="pb-4">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Badge variant="secondary">{typeLabel[question.type] ?? question.type}</Badge>
            {question.section && (
              <Badge variant="outline" className="text-xs">{question.section}</Badge>
            )}
          </div>
          <span className="font-display text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            {index + 1} <span className="text-border">/ {total}</span>
          </span>
        </div>
        <p className="text-lg font-display font-semibold text-foreground leading-snug">
          {question.text}
        </p>
        {question.imageUrl && (
          <img
            src={assetUrl(question.imageUrl)}
            alt="Question illustration"
            className="mt-3 rounded-xl max-h-56 object-contain border border-border"
          />
        )}
      </CardHeader>
      <CardContent className="pt-0">
        <form onSubmit={handleSubmit} className="space-y-3">
          {(question.type === "MCQ" || question.type === "TRUE_FALSE") && (
            <div className="space-y-2">
              {question.options?.map((opt, i) => (
                <OptionButton
                  key={i}
                  text={opt.text}
                  imageUrl={opt.imageUrl}
                  index={i}
                  selected={selectedOption === i}
                  correct={showResult && ((opt.isCorrect ?? false) || (isCorrect && selectedOption === i))}
                  wrong={showResult && selectedOption === i && !(opt.isCorrect ?? false) && !isCorrect}
                  disabled={disabled || showResult}
                  onClick={setSelectedOption}
                />
              ))}
            </div>
          )}

          {question.type === "MULTI_SELECT" && (
            <div className="space-y-2">
              {question.options?.map((opt, i) => (
                <OptionButton
                  key={i}
                  text={opt.text}
                  imageUrl={opt.imageUrl}
                  index={i}
                  selected={selectedOptions.includes(i)}
                  correct={showResult && ((opt.isCorrect ?? false) || (isCorrect && selectedOptions.includes(i)))}
                  wrong={showResult && selectedOptions.includes(i) && !(opt.isCorrect ?? false) && !isCorrect}
                  disabled={disabled || showResult}
                  onClick={toggleMultiOption}
                />
              ))}
            </div>
          )}

          {(question.type === "FILL_BLANK" || question.type === "NUMERIC") && (
            <div className="space-y-1.5">
              <Input
                type="text"
                inputMode={question.type === "NUMERIC" ? "decimal" : "text"}
                pattern={question.type === "NUMERIC" ? "-?(?:[0-9]+(?:\\.[0-9]*)?|\\.[0-9]+)" : undefined}
                placeholder={question.type === "NUMERIC" ? "Enter numeric answer…" : "Type your answer…"}
                value={textAnswer}
                maxLength={5000}
                onKeyDown={(e) => {
                  if (question.type !== "NUMERIC") return;
                  if (e.key.length === 1 && !/[0-9.-]/.test(e.key)) {
                    e.preventDefault();
                    setNumericInputError("Enter a valid number. Letters are not allowed.");
                  } else if (e.key === "." && textAnswer.includes(".")) {
                    e.preventDefault();
                    setNumericInputError("Enter a valid number with only one decimal point.");
                  } else if (e.key === "-" && textAnswer.length > 0) {
                    e.preventDefault();
                    setNumericInputError("The minus sign can only be at the beginning.");
                  }
                }}
                onPaste={(e) => {
                  if (question.type !== "NUMERIC") return;
                  const value = e.clipboardData.getData("text").trim();
                  if (!/^-?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)$/.test(value)) {
                    e.preventDefault();
                    setNumericInputError("Enter a valid number. Letters are not allowed.");
                  }
                }}
                onChange={(e) => {
                  setTextAnswer(e.target.value);
                  if (question.type === "NUMERIC") {
                    setNumericInputError(e.target.value.trim() && Number.isNaN(Number(e.target.value.trim())) ? "Enter a valid number." : null);
                  }
                }}
                disabled={disabled || showResult}
                className="text-base"
                autoFocus
              />
              {question.type === "NUMERIC" && numericInputError && (
                <p className="text-xs text-destructive" role="alert">{numericInputError}</p>
              )}
            </div>
          )}

          {question.type === "SHORT_ANSWER" && (
            <textarea
              placeholder="Write your answer…"
              value={textAnswer}
              maxLength={5000}
              onChange={(e) => setTextAnswer(e.target.value)}
              disabled={disabled || showResult}
              rows={3}
              className="w-full rounded-md border border-border bg-input p-3 text-sm"
              autoFocus
            />
          )}

          {/* Action buttons stay mounted during feedback (disabled) so the
              rest of the quiz UI does not disappear for that moment. */}
          <div className="flex gap-2 mt-2">
            {onSkip && (
              <Button
                type="button"
                variant="ghost"
                onClick={onSkip}
                disabled={disabled || showResult}
                className="shrink-0"
              >
                Skip
              </Button>
            )}
            <Button type="submit" disabled={submitDisabled || showResult} className="flex-1" size="lg">
              Submit Answer
            </Button>
          </div>
        </form>

        {showResult && (
          <div
            className="mt-3 space-y-2"
          >
            <div
              className={cn(
                "flex items-center gap-2.5 rounded-xl border p-3.5",
                isCorrect
                  ? "border-success/30 bg-success/10 text-success"
                  : "border-destructive/30 bg-destructive/10 text-destructive"
              )}
            >
              {isCorrect ? (
                <CheckCircle2 className="h-5 w-5 shrink-0" />
              ) : (
                <XCircle className="h-5 w-5 shrink-0" />
              )}
              <span className="font-display font-semibold">
                {isCorrect ? "Correct!" : "Incorrect"}
              </span>
            </div>
            {isTextType && question.correctAnswer && (
              <div className="rounded-lg border border-success/30 bg-success/5 px-3.5 py-3 text-sm">
                <span className="font-semibold text-muted-foreground">Correct answer: </span>
                <span className="font-medium text-success">{question.correctAnswer}</span>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
