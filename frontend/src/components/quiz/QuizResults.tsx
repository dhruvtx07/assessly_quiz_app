import { Card, CardContent } from "../ui/card";
import { Button } from "../ui/button";
import { Badge } from "../ui/badge";
import { Progress } from "../ui/progress";
import ShareButton from "../share/ShareButton";
import { formatTime, formatDate, assetUrl } from "../../lib/utils";
import { useNavigate } from "react-router-dom";
import { Trophy, CheckCircle2, XCircle, Star, MinusCircle, Clock } from "lucide-react";
import type { Answer, Attempt } from "../../types";
import { cn } from "../../lib/utils";

interface QuizResultsProps {
  attempt: Attempt;
  showActions?: boolean;
}

const CHOICE_QUESTION_TYPES = new Set(["MCQ", "TRUE_FALSE", "MULTI_SELECT"]);
const OPTION_LETTERS = "ABCDEFGHIJ".split("");

function toSelectedIndices(selectedOption?: number | number[] | null): number[] {
  if (selectedOption == null) return [];
  return Array.isArray(selectedOption) ? selectedOption : [selectedOption];
}

/** One question in the post-exam review: the student's answer and the key. */
function AnswerReview({ answer }: { answer: Answer }) {
  const question = answer.question;
  const answered = answer.isAnswered !== false;
  const options = question?.options ?? [];
  const isChoice = CHOICE_QUESTION_TYPES.has(question?.type ?? "") || options.length > 0;
  const selected = toSelectedIndices(answer.selectedOption);
  const textAnswer = answer.textAnswer?.trim() ?? "";
  const correctText = question?.correctAnswer?.trim() ?? "";

  return (
    <div
      className={cn(
        "rounded-xl border p-3.5",
        !answered && "border-border bg-card",
        answered && answer.isCorrect && "border-success/20 bg-success/5",
        answered && !answer.isCorrect && "border-destructive/20 bg-destructive/5",
      )}
    >
      <div className="flex items-start gap-3">
        {!answered ? (
          <MinusCircle className="h-4.5 w-4.5 shrink-0 mt-0.5 text-muted-foreground" />
        ) : answer.isCorrect ? (
          <CheckCircle2 className="h-4.5 w-4.5 shrink-0 mt-0.5 text-success" />
        ) : (
          <XCircle className="h-4.5 w-4.5 shrink-0 mt-0.5 text-destructive" />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <span className="text-sm text-foreground">{question?.text}</span>
            <Badge
              variant={!answered ? "secondary" : answer.isCorrect ? "success" : "destructive"}
              className="shrink-0"
            >
              {answered ? `${answer.points}/${question?.points ?? 0}` : "-"}
            </Badge>
          </div>

          {isChoice ? (
            <ul className="mt-2.5 space-y-1.5">
              {options.map((option, index) => {
                const isRight = Boolean(option.isCorrect);
                const picked = selected.includes(index);
                const letter = OPTION_LETTERS[index] ?? String(index + 1);
                return (
                  <li
                    key={index}
                    className={cn(
                      "flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs",
                      isRight && "border-success/30 bg-success/10 text-success",
                      picked && !isRight && "border-destructive/30 bg-destructive/10 text-destructive",
                      !isRight && !picked && "border-border bg-background text-muted-foreground",
                    )}
                  >
                    <span
                      className={cn(
                        "flex h-5 w-5 shrink-0 items-center justify-center rounded text-[10px] font-bold",
                        isRight && "bg-success text-white",
                        picked && !isRight && "bg-destructive text-white",
                        !isRight && !picked && "bg-secondary text-muted-foreground",
                      )}
                    >
                      {letter}
                    </span>
                    {option.imageUrl && (
                      <img
                        src={assetUrl(option.imageUrl)}
                        alt=""
                        className="h-8 w-8 shrink-0 rounded border border-border object-cover"
                      />
                    )}
                    <span className="flex-1">{option.text}</span>
                    <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide">
                      {picked && isRight
                        ? "Your answer · Correct"
                        : picked
                          ? "Your answer"
                          : isRight
                            ? "Correct answer"
                            : ""}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="mt-2.5 space-y-1.5 text-xs">
              <div className="flex gap-2">
                <span className="w-24 shrink-0 font-semibold uppercase tracking-wide text-muted-foreground">
                  Your answer
                </span>
                <span
                  className={cn(
                    "min-w-0 break-words",
                    !answered
                      ? "italic text-muted-foreground"
                      : answer.isCorrect
                        ? "text-success"
                        : "text-destructive",
                  )}
                >
                  {answered ? textAnswer || (answer.imageUrl ? "Photo attached" : "-") : "Not answered"}
                </span>
              </div>
              {correctText && (
                <div className="flex gap-2">
                  <span className="w-24 shrink-0 font-semibold uppercase tracking-wide text-muted-foreground">
                    Correct answer
                  </span>
                  <span className="min-w-0 break-words text-success">{correctText}</span>
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 mt-1.5 text-xs text-muted-foreground">
            {!answered && <span>Not answered</span>}
            {answer.timeTaken != null && answer.timeTaken > 0 && (
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3 w-3" /> {answer.timeTaken}s
              </span>
            )}
          </div>
          {answer.imageUrl && (
            <img
              src={assetUrl(answer.imageUrl)}
              alt="Submitted photo"
              className="mt-2 max-h-24 rounded-md border border-border"
            />
          )}
        </div>
      </div>
    </div>
  );
}

export default function QuizResults({ attempt, showActions = true }: QuizResultsProps) {
  const navigate = useNavigate();
  const pct = Math.round(attempt.percentage);
  const isPassing = pct >= 70;

  const reveal = attempt.quiz?.revealAnswers ?? "AFTER_SUBMIT";
  const hideAnswers = reveal === "NEVER" || Boolean(attempt.resultsPending);
  const answers = attempt.answers ?? [];
  const answeredCount = answers.filter((answer) => answer.isAnswered !== false).length;
  const unansweredCount = answers.length - answeredCount;

  return (
    <div className="mx-auto max-w-2xl space-y-5 animate-slide-up">
      {/* Score hero */}
      <Card className={cn(
        "relative overflow-hidden border",
        isPassing ? "border-primary/30" : "border-border"
      )}>
        {isPassing && (
          <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/60 to-transparent" />
        )}
        <CardContent className="pt-8 pb-6 text-center space-y-4">
          {/* Icon */}
          <div className={cn(
            "mx-auto flex h-16 w-16 items-center justify-center rounded-2xl",
            isPassing ? "bg-primary/20 text-primary" : "bg-secondary text-muted-foreground"
          )}>
            {isPassing ? (
              <Trophy className="h-8 w-8" />
            ) : (
              <Star className="h-8 w-8" />
            )}
          </div>

          <div>
            <p className="font-display text-3xl font-bold text-foreground">Quiz Complete!</p>
            <p className="text-muted-foreground mt-1">{attempt.quiz?.title}</p>
          </div>

          {/* Stats row */}
          <div className="grid grid-cols-3 gap-4 py-4 border-y border-border">
            <div>
              <p className={cn(
                "font-display text-4xl font-bold",
                isPassing ? "text-primary" : "text-foreground"
              )}>
                {pct}%
              </p>
              <p className="text-xs text-muted-foreground mt-1 uppercase tracking-wider font-display font-semibold">Score</p>
            </div>
            <div>
              <p className="font-display text-4xl font-bold text-foreground">
                {attempt.score}/{attempt.totalPoints}
              </p>
              <p className="text-xs text-muted-foreground mt-1 uppercase tracking-wider font-display font-semibold">Points</p>
            </div>
            <div>
              <p className="font-display text-4xl font-bold text-foreground">
                {formatTime(attempt.timeTaken)}
              </p>
              <p className="text-xs text-muted-foreground mt-1 uppercase tracking-wider font-display font-semibold">Time</p>
            </div>
          </div>

          <Progress value={attempt.percentage} className="h-2" />

          {attempt.completedAt && (
            <p className="text-xs text-muted-foreground">{formatDate(attempt.completedAt)}</p>
          )}
        </CardContent>
      </Card>

      {/* Answer visibility */}
      {attempt.resultsPending ? (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-5 text-center space-y-1">
          <p className="text-sm font-semibold text-amber-400">Results Scheduled</p>
          <p className="text-xs text-muted-foreground">
            Your submission is recorded. Scores and answer details will be announced on{" "}
            {attempt.quiz?.resultsReleaseAt
              ? new Date(attempt.quiz.resultsReleaseAt).toLocaleString()
              : "the scheduled release time"}
            .
          </p>
        </div>
      ) : hideAnswers ? (
        <div className="rounded-xl border border-border bg-card p-4 text-center">
          <p className="text-sm text-muted-foreground">
            Answer details are hidden for this quiz.
          </p>
          {answers.length > 0 && (
            <p className="text-xs text-muted-foreground mt-1">
              You answered {answeredCount} of {answers.length} question{answers.length === 1 ? "" : "s"}.
            </p>
          )}
        </div>
      ) : (
        answers.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="font-display font-semibold text-sm uppercase tracking-wider text-muted-foreground">
                Question Breakdown
              </p>
              <p className="text-xs text-muted-foreground">
                {answeredCount} answered · {unansweredCount} unanswered
              </p>
            </div>
            {answers.map((ans) => (
              <AnswerReview key={ans.id} answer={ans} />
            ))}
          </div>
        )
      )}

      {/* Actions */}
      {showActions && (
        <div className="flex gap-3">
          <Button variant="outline" className="flex-1" onClick={() => navigate(-1)}>
            Back
          </Button>
          <ShareButton
            kind="scorecard"
            id={attempt.id}
            label="Share"
            size="default"
            className="flex-1"
          />
          <Button className="flex-1" onClick={() => navigate("/student/quizzes")}>
            More Quizzes
          </Button>
        </div>
      )}
    </div>
  );
}
