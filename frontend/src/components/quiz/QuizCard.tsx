import { useState } from "react";
import { Card, CardContent, CardHeader, CardFooter } from "../ui/card";
import { Button } from "../ui/button";
import { Badge } from "../ui/badge";
import { useNavigate } from "react-router-dom";
import ShareButton from "../share/ShareButton";
import ConfirmDialog from "../common/ConfirmDialog";
import { BookOpen, Clock, Users, ChevronRight, Globe2, EyeOff, CheckCircle2, CalendarClock, Trash2, LockKeyhole } from "lucide-react";
import type { Quiz, TimerType } from "../../types";

interface QuizCardProps {
  quiz: Quiz;
  isTeacher?: boolean;
  onTogglePublish?: (quiz: Quiz) => void;
  onDelete?: (quiz: Quiz) => void;
  publishing?: boolean;
  deleting?: boolean;
}

export default function QuizCard({
  quiz,
  isTeacher = false,
  onTogglePublish,
  onDelete,
  publishing = false,
  deleting = false,
}: QuizCardProps) {
  const navigate = useNavigate();
  const [confirmReattempt, setConfirmReattempt] = useState(false);

  const myAttempts = quiz.myAttemptCount ?? 0;
  const maxReached = quiz.maxAttempts != null && myAttempts >= quiz.maxAttempts;
  const isScheduledFuture = Boolean(quiz.scheduledAt && new Date(quiz.scheduledAt) > new Date());
  const isClosed = Boolean(quiz.closesAt && new Date(quiz.closesAt) < new Date());

  const timerLabels: Record<TimerType, string | null> = {
    NONE: null,
    PER_QUIZ: `${quiz.timerSeconds}s total`,
    PER_QUESTION: `${quiz.timerSeconds}s/q`,
  };

  return (
    <Card className="group flex flex-col card-lift border-border overflow-hidden">
      {/* Top accent bar */}
      <div className="h-0.5 bg-gradient-to-r from-primary/40 via-primary/60 to-primary/20" />

      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-2">
          <h3 className="font-display font-semibold text-foreground leading-snug line-clamp-2 flex-1">
            {quiz.title}
          </h3>
          {isTeacher && (
            <Badge variant={quiz.isPublished ? "success" : "secondary"} className="shrink-0 ml-1">
              {quiz.isPublished ? "Published" : "Draft"}
            </Badge>
          )}
        </div>
        {quiz.description && (
          <p className="text-sm text-muted-foreground line-clamp-2 mt-1">{quiz.description}</p>
        )}
      </CardHeader>

      <CardContent className="flex-1 pb-4">
        <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <BookOpen className="h-3.5 w-3.5 text-primary/70" />
            {quiz._count?.questions || 0} questions
          </span>
          {timerLabels[quiz.timerType] && (
            <span className="flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-primary/70" />
              {timerLabels[quiz.timerType]}
            </span>
          )}
          <span className="flex items-center gap-1.5">
            <Users className="h-3.5 w-3.5 text-primary/70" />
            {quiz._count?.attempts || 0} attempts
          </span>
        </div>
        <div className="flex flex-wrap gap-2 mt-3">
          {quiz.category && (
            <Badge variant="outline" className="text-xs">
              {quiz.category}
            </Badge>
          )}
          {!isTeacher && myAttempts > 0 && (
            <Badge variant="success" className="text-xs gap-1">
              <CheckCircle2 className="h-3 w-3" /> Attempted ({myAttempts})
            </Badge>
          )}
          {isScheduledFuture && quiz.scheduledAt && (
            <Badge variant="secondary" className="text-xs gap-1">
              <CalendarClock className="h-3 w-3" /> Starts {new Date(quiz.scheduledAt).toLocaleDateString()}
            </Badge>
          )}
        </div>
      </CardContent>

      <CardFooter className="gap-2 pt-0">
        {isTeacher ? (
          <>
            <Button variant="outline" size="sm" className="flex-1" onClick={() => navigate(`/teacher/quizzes/${quiz.id}`)}>
              {quiz.isLocked ? <LockKeyhole className="h-3.5 w-3.5 mr-1" /> : null} Edit
            </Button>
            <Button size="sm" className="flex-1" onClick={() => navigate(`/teacher/quizzes/${quiz.id}/analytics`)}>
              Analytics
            </Button>
            {onTogglePublish && (
              <Button
                variant="outline"
                size="icon"
                className="h-9 w-9 shrink-0"
                onClick={() => onTogglePublish(quiz)}
                disabled={publishing}
                aria-label={quiz.isPublished ? "Unpublish quiz" : "Publish quiz"}
              >
                {quiz.isPublished ? <EyeOff className="h-4 w-4" /> : <Globe2 className="h-4 w-4" />}
              </Button>
            )}
            <ShareButton
              kind="quiz"
              id={quiz.id}
              iconOnly
              className="h-9 w-9 shrink-0"
              disabled={!quiz.isPublished}
              aria-label={quiz.isPublished ? "Copy share link" : "Publish the quiz before sharing"}
            />
            {onDelete && (
              <Button
                variant="outline"
                size="icon"
                className="h-9 w-9 shrink-0 text-destructive hover:text-destructive"
                onClick={() => onDelete(quiz)}
                disabled={deleting}
                aria-label="Delete quiz"
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            )}
          </>
        ) : (
          <>
            <Button
              size="sm"
              className="flex-1 group-hover:glow-primary transition-shadow"
              disabled={maxReached || isScheduledFuture || isClosed}
              onClick={() => {
                if (myAttempts > 0) {
                  setConfirmReattempt(true);
                } else {
                  navigate(`/student/quizzes/${quiz.id}`);
                }
              }}
            >
              {maxReached
                ? "Max Attempts Reached"
                : isScheduledFuture
                  ? "Scheduled"
                  : isClosed
                    ? "Closed"
                    : myAttempts > 0
                      ? "Attempt Again"
                      : "Start Quiz"}
              {!maxReached && !isScheduledFuture && !isClosed && <ChevronRight className="h-3.5 w-3.5 ml-1" />}
            </Button>
            <Button variant="outline" size="sm" onClick={() => navigate(`/student/quizzes/${quiz.id}/leaderboard`)}>
              <Users className="h-3.5 w-3.5" />
            </Button>
          </>
        )}
      </CardFooter>
      <ConfirmDialog
        open={confirmReattempt}
        onOpenChange={setConfirmReattempt}
        title="Already Attempted"
        description={`You have already attempted "${quiz.title}" ${myAttempts} time${myAttempts === 1 ? "" : "s"}. Do you want to start a new attempt?`}
        confirmLabel="Start New Attempt"
        onConfirm={() => {
          setConfirmReattempt(false);
          navigate(`/student/quizzes/${quiz.id}`);
        }}
      />
    </Card>
  );
}
