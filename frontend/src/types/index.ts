// Domain types shared across the frontend

export type Role = "STUDENT" | "TEACHER";
export type TimerType = "NONE" | "PER_QUIZ" | "PER_QUESTION";
export type QuestionType = "MCQ" | "TRUE_FALSE" | "FILL_BLANK" | "MULTI_SELECT" | "SHORT_ANSWER" | "NUMERIC";
export type QuizMode = "NORMAL" | "LIVE" | "BOTH";
export type AnswerReveal = "DURING_ATTEMPT" | "AFTER_SUBMIT" | "NEVER";
export type SessionStatus = "WAITING" | "IN_PROGRESS" | "FINISHED";

export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
  createdAt?: string;
}

export interface QuizOption {
  text: string;
  isCorrect?: boolean;
  imageUrl?: string | null;
}

export interface Question {
  id: string;
  type: QuestionType;
  section?: string | null;
  text: string;
  imageUrl?: string | null;
  options?: QuizOption[] | null;
  correctAnswer?: string | null;
  points: number;
  negativePoints?: number;
  order: number;
  quizId: string;
}

export interface Quiz {
  id: string;
  title: string;
  description?: string | null;
  category?: string | null;
  isPublished: boolean;
  publishedAt?: string | null;
  quizMode?: QuizMode;
  timerType: TimerType;
  timerSeconds?: number | null;
  revealAnswers?: AnswerReveal;
  maxAttempts?: number | null;
  scheduledAt?: string | null;
  closesAt?: string | null;
  resultsReleaseAt?: string | null;
  negativeMarking?: boolean;
  antiCheat?: boolean;
  isLocked?: boolean;
  myAttemptCount?: number;
  lastAttemptId?: string | null;
  teacherId: string;
  teacher?: { name: string };
  questions?: Question[];
  _count?: {
    questions: number;
    attempts: number;
  };
  createdAt?: string;
  updatedAt?: string;
}

export interface Answer {
  id: string;
  questionId: string;
  isAnswered?: boolean;
  isCorrect: boolean;
  points: number;
  timeTaken?: number;
  imageUrl?: string | null;
  selectedOption?: number | number[] | null;
  textAnswer?: string | null;
  question?: {
    id?: string;
    type?: QuestionType;
    text: string;
    section?: string | null;
    points: number;
    correctAnswer?: string | null;
    options?: QuizOption[] | null;
    imageUrl?: string | null;
  };
}

export interface Attempt {
  id: string;
  quizId: string;
  studentId: string;
  score: number;
  totalPoints: number;
  percentage: number;
  timeTaken: number;
  isLive?: boolean;
  liveSessionId?: string | null;
  resultsPending?: boolean;
  tabSwitchCount?: number;
  fullscreenExits?: number;
  proctorFlags?: Array<{ type: string; detail?: string; at: string }>;
  completedAt?: string | null;
  startedAt: string;
  quiz?: { title: string; id: string; revealAnswers?: AnswerReveal; resultsReleaseAt?: string | null };
  student?: { id: string; name: string };
  answers?: Answer[];
}

export interface LiveResult {
  studentId: string;
  studentName: string;
  score: number;
  totalPoints: number;
  percentage: number;
  attemptId: string;
}

export interface LiveSession {
  id: string;
  quizId: string;
  teacherId: string;
  joinCode: string;
  status: SessionStatus;
  currentQuestion: number;
  showResults: boolean;
  showLeaderboard: boolean;
  requireAdmission?: boolean;
  questionStartedAt?: string | null;
  questionEndsAt?: string | null;
  quiz?: Quiz;
}

export interface LiveParticipant {
  studentId: string;
  name: string;
  online: boolean;
  admitted?: boolean;
}

export interface SessionSnapshot {
  session: LiveSession;
  currentQuestion: Question | null;
  questionIndex: number;
  totalQuestions: number;
  participants: LiveParticipant[];
  answers: Array<{
    studentId: string;
    questionId: string;
    selectedOption: number | number[] | null;
    textAnswer?: string | null;
    isCorrect: boolean;
  }>;
  sessionFinished: boolean;
  sessionResults: LiveResult[];
  teacherOnline: boolean;
  questionEndsAt?: string | null;
}

export interface QuizPageMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface QuizPage {
  items: Quiz[];
  meta: QuizPageMeta;
}

export interface LeaderboardEntry {
  rank: number;
  student: { id: string; name: string };
  score: number;
  totalPoints: number;
  percentage: number;
  timeTaken: number;
  completedAt?: string | null;
}

export interface QuestionStat {
  questionId: string;
  text: string;
  totalAnswers: number;
  answered?: number;
  unanswered?: number;
  correctAnswers: number;
  accuracy: number;
}

export interface ScoreDistribution {
  range: string;
  count: number;
}

export interface QuizAnalytics {
  totalAttempts: number;
  averageScore: number;
  averagePercentage: number;
  totalAnswers?: number;
  answered?: number;
  unanswered?: number;
  completionRate?: number;
  scoreDistribution: ScoreDistribution[];
  questionStats: QuestionStat[];
  recentAttempts: Attempt[];
}

export interface QuizStudentStats {
  student: { id: string; name: string; email: string };
  attempts: number;
  bestPercentage: number;
  bestScore: number;
  totalPoints: number;
  averagePercentage: number;
  timeTaken: number;
  lastAttemptAt: string | null;
}

export interface TeacherOverview {
  totalQuizzes: number;
  publishedQuizzes: number;
  totalQuestions: number;
  startedAttempts: number;
  completedAttempts: number;
  completionRate: number;
  uniqueStudents: number;
  averagePercentage: number;
  attemptsByDay: Array<{ date: string; count: number }>;
  topQuizzes: Array<{ id: string; title: string; attempts: number; averagePercentage: number }>;
  recentAttempts: Attempt[];
}

// ── Public share links ──────────────────────────────────────────────────────

export type ShareKind = "quiz" | "live" | "scorecard";

export interface ShareLink {
  token: string;
  kind: ShareKind;
  path: string;
  expiresAt: string | null;
}

export interface SharedQuiz {
  id: string;
  title: string;
  description: string | null;
  category: string | null;
  timerType: TimerType;
  timerSeconds: number | null;
  revealAnswers: AnswerReveal;
  questionCount: number;
  teacherName: string;
  updatedAt: string;
}

export interface SharedLiveSession {
  id: string;
  joinCode: string;
  status: SessionStatus;
  participantCount: number;
  startedAt: string | null;
  quiz: {
    id: string;
    title: string;
    description: string | null;
    questionCount: number;
  };
}

export type SharePayload =
  | { kind: "quiz"; sharedBy: string; quiz: SharedQuiz }
  | { kind: "live"; sharedBy: string; session: SharedLiveSession }
  | { kind: "scorecard"; sharedBy: string; attempt: Attempt };
