import { describe, it, expect, vi, beforeEach } from "vitest";
import { prismaMock } from "./helpers/prismaMock.js";

vi.mock("../src/config/db.js", () => ({ default: prismaMock }));

const { getStudentHistory, startAttempt, sanitizeAttemptForStudent } =
  await import("../src/services/attempt.service.js");

describe("attempt.service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("startAttempt", () => {
    const quizFor = (maxAttempts: number | null) => ({
      id: "quiz-1",
      isPublished: true,
      maxAttempts,
      timerType: "NONE",
      timerSeconds: null,
      revealAnswers: "AFTER_SUBMIT",
      questions: [],
    });

    it("allows a student to start when under the configured attempt limit", async () => {
      prismaMock.quiz.findUnique.mockResolvedValue(quizFor(2));
      prismaMock.attempt.count.mockResolvedValue(1);
      prismaMock.attempt.create.mockResolvedValue({ id: "attempt-1", startedAt: new Date(), expiresAt: null });

      await expect(startAttempt("quiz-1", "student-1")).resolves.toBeDefined();
      expect(prismaMock.attempt.create).toHaveBeenCalled();
    });

    it("blocks a student once they have reached the maximum attempts", async () => {
      prismaMock.quiz.findUnique.mockResolvedValue(quizFor(1));
      prismaMock.attempt.count.mockResolvedValue(1);

      await expect(startAttempt("quiz-1", "student-1")).rejects.toMatchObject({ statusCode: 400 });
      expect(prismaMock.attempt.create).not.toHaveBeenCalled();
    });

    it("allows unlimited attempts when no limit is configured", async () => {
      prismaMock.quiz.findUnique.mockResolvedValue(quizFor(null));
      prismaMock.attempt.count.mockResolvedValue(99);
      prismaMock.attempt.create.mockResolvedValue({ id: "attempt-2", startedAt: new Date(), expiresAt: null });

      await expect(startAttempt("quiz-1", "student-1")).resolves.toBeDefined();
      expect(prismaMock.attempt.create).toHaveBeenCalled();
    });

    const question = {
      id: "question-1",
      type: "MCQ",
      section: null,
      text: "Pick the correct option",
      imageUrl: null,
      options: [
        { text: "Correct", isCorrect: true },
        { text: "Wrong", isCorrect: false },
      ],
      correctAnswer: "Correct",
      order: 0,
      points: 1,
      negativePoints: 0,
    };

    const quizWithQuestion = (revealAnswers: "DURING_ATTEMPT" | "AFTER_SUBMIT" | "NEVER") => ({
      ...quizFor(null),
      revealAnswers,
      questions: [question],
    });

    it("omits the answer key while an AFTER_SUBMIT quiz is in progress", async () => {
      prismaMock.quiz.findUnique.mockResolvedValue(quizWithQuestion("AFTER_SUBMIT"));
      prismaMock.attempt.create.mockResolvedValue({ id: "attempt-3", startedAt: new Date(), expiresAt: null });

      const result = await startAttempt("quiz-1", "student-1");

      expect(result.questions[0]).not.toHaveProperty("correctAnswer");
      expect(result.questions[0].options?.[0]).not.toHaveProperty("isCorrect");
    });

    it("omits the answer key while a NEVER quiz is in progress", async () => {
      prismaMock.quiz.findUnique.mockResolvedValue(quizWithQuestion("NEVER"));
      prismaMock.attempt.create.mockResolvedValue({ id: "attempt-4", startedAt: new Date(), expiresAt: null });

      const result = await startAttempt("quiz-1", "student-1");

      expect(result.questions[0]).not.toHaveProperty("correctAnswer");
      expect(result.questions[0].options?.[0]).not.toHaveProperty("isCorrect");
    });

    it("includes the answer key during a DURING_ATTEMPT quiz", async () => {
      prismaMock.quiz.findUnique.mockResolvedValue(quizWithQuestion("DURING_ATTEMPT"));
      prismaMock.attempt.create.mockResolvedValue({ id: "attempt-5", startedAt: new Date(), expiresAt: null });

      const result = await startAttempt("quiz-1", "student-1");

      expect(result.questions[0]).toHaveProperty("correctAnswer", "Correct");
      expect(result.questions[0].options?.[0]).toMatchObject({ isCorrect: true });
    });
  });

  describe("getStudentHistory", () => {
    it("applies pagination values", async () => {
      prismaMock.attempt.findMany.mockResolvedValue([]);

      await getStudentHistory("student-1", undefined, 2, 25);

      expect(prismaMock.attempt.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          take: 25,
          skip: 25,
          where: expect.objectContaining({ studentId: "student-1" }),
        })
      );
    });

    it("clamps invalid pagination input to safe bounds", async () => {
      prismaMock.attempt.findMany.mockResolvedValue([]);

      await getStudentHistory("student-1", undefined, 0, 500);

      expect(prismaMock.attempt.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          take: 100,
          skip: 0,
        })
      );
    });
  });

  describe("sanitizeAttemptForStudent", () => {
    const makeAttempt = (
      revealAnswers: "DURING_ATTEMPT" | "AFTER_SUBMIT" | "NEVER",
      resultsReleaseAt: Date | null = null,
    ) => ({
      id: "attempt-1",
      score: 10,
      percentage: 50,
      quiz: { revealAnswers, teacherId: "teacher-1", resultsReleaseAt },
      answers: [
        {
          id: "answer-1",
          isCorrect: false,
          points: 0,
          selectedOption: 0,
          question: {
            id: "question-1",
            text: "Pick the correct option",
            options: [
              { text: "Correct", isCorrect: true },
              { text: "Wrong", isCorrect: false },
            ],
            correctAnswer: "Correct",
          },
        },
      ],
    });

    it("sends full answers after submit when the quiz reveals after submission", () => {
      const result = sanitizeAttemptForStudent(makeAttempt("AFTER_SUBMIT"), "student-1") as {
        answers: unknown[];
      };

      expect(result.answers).toHaveLength(1);
    });

    it("sends full answers for during-attempt quizzes", () => {
      const result = sanitizeAttemptForStudent(makeAttempt("DURING_ATTEMPT"), "student-1") as {
        answers: unknown[];
      };

      expect(result.answers).toHaveLength(1);
    });

    it("omits the answers collection entirely when answers are never revealed", () => {
      const result = sanitizeAttemptForStudent(makeAttempt("NEVER"), "student-1");

      expect(result).not.toHaveProperty("answers");
      expect(result).not.toHaveProperty("resultsPending");
    });

    it("keeps full answers for the owning teacher regardless of reveal mode", () => {
      const result = sanitizeAttemptForStudent(makeAttempt("NEVER"), "teacher-1");

      expect(result).toHaveProperty("answers");
    });

    it("hides answers and the score while scheduled results are pending", () => {
      const future = new Date(Date.now() + 60_000);
      const result = sanitizeAttemptForStudent(makeAttempt("AFTER_SUBMIT", future), "student-1") as {
        score: number;
        percentage: number;
        resultsPending?: boolean;
      };

      expect(result).not.toHaveProperty("answers");
      expect(result.score).toBe(0);
      expect(result.percentage).toBe(0);
      expect(result.resultsPending).toBe(true);
    });
  });
});
