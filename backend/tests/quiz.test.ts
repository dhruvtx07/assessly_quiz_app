import { describe, it, expect, vi, beforeEach } from "vitest";
import { prismaMock } from "./helpers/prismaMock.js";

vi.mock("../src/config/db.js", () => ({ default: prismaMock }));

const { createQuiz, getQuizzes, getQuizById, updateQuiz, deleteQuiz } =
  await import("../src/services/quiz.service.js");

const TEACHER_ID = "teacher-uuid";
const QUIZ_ID = "quiz-uuid";

const mockQuiz = {
  id: QUIZ_ID,
  title: "Math Quiz",
  description: "Chapter 1",
  teacherId: TEACHER_ID,
  isPublished: true,
  timerType: "NONE",
  questions: [],
};

describe("quiz.service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.quiz.findMany.mockResolvedValue([]);
    prismaMock.quiz.count.mockResolvedValue(0);
  });

  describe("createQuiz", () => {
    it("creates a quiz belonging to the teacher", async () => {
      prismaMock.quiz.create.mockResolvedValue(mockQuiz);

      const result = await createQuiz(TEACHER_ID, { title: "Math Quiz" });

      expect(prismaMock.quiz.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ teacherId: TEACHER_ID }),
        })
      );
      expect(result.title).toBe("Math Quiz");
    });

    it("passes the teacher defined max attempts through to the create call", async () => {
      prismaMock.quiz.create.mockResolvedValue(mockQuiz);

      await createQuiz(TEACHER_ID, { title: "Math Quiz", maxAttempts: 3 });

      expect(prismaMock.quiz.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ maxAttempts: 3 }),
        })
      );
    });

    it("defaults maxAttempts to unlimited when not provided", async () => {
      prismaMock.quiz.create.mockResolvedValue(mockQuiz);

      await createQuiz(TEACHER_ID, { title: "Math Quiz" });

      expect(prismaMock.quiz.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ maxAttempts: null }),
        })
      );
    });
  });

  describe("getQuizzes", () => {
    it("returns a paginated envelope with no filter", async () => {
      prismaMock.quiz.findMany.mockResolvedValue([mockQuiz]);
      prismaMock.quiz.count.mockResolvedValue(1);

      const result = await getQuizzes();
      expect(result.items).toHaveLength(1);
      expect(result.meta).toEqual({ page: 1, limit: 20, total: 1, totalPages: 1 });
      expect(prismaMock.quiz.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: {} })
      );
    });

    it("filters by teacherId", async () => {
      prismaMock.quiz.findMany.mockResolvedValue([mockQuiz]);

      await getQuizzes({ teacherId: TEACHER_ID });

      expect(prismaMock.quiz.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { teacherId: TEACHER_ID } })
      );
    });

    it("filters published quizzes for students", async () => {
      prismaMock.quiz.findMany.mockResolvedValue([]);

      await getQuizzes({ published: true });

      expect(prismaMock.quiz.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { isPublished: true } })
      );
    });

    it("applies search and category filters", async () => {
      prismaMock.quiz.findMany.mockResolvedValue([]);

      await getQuizzes({ search: "math", category: "Algebra" });

      expect(prismaMock.quiz.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            category: "Algebra",
            OR: expect.any(Array),
          }),
        })
      );
    });

    it("applies pagination options", async () => {
      prismaMock.quiz.findMany.mockResolvedValue([]);

      await getQuizzes({}, { page: 3, limit: 15 });

      expect(prismaMock.quiz.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          take: 15,
          skip: 30,
        })
      );
    });
  });

  describe("getQuizById", () => {
    it("returns quiz when found", async () => {
      prismaMock.quiz.findUnique.mockResolvedValue(mockQuiz);

      const result = await getQuizById(QUIZ_ID);
      expect(result.id).toBe(QUIZ_ID);
    });

    it("throws 404 when quiz not found", async () => {
      prismaMock.quiz.findUnique.mockResolvedValue(null);

      await expect(getQuizById("missing")).rejects.toMatchObject({ statusCode: 404 });
    });
  });

  describe("updateQuiz", () => {
    it("updates quiz when teacher owns it", async () => {
      prismaMock.quiz.findUnique.mockResolvedValue(mockQuiz);
      prismaMock.quiz.update.mockResolvedValue({ ...mockQuiz, title: "Updated" });

      const result = await updateQuiz(QUIZ_ID, TEACHER_ID, { title: "Updated" });
      expect(result.title).toBe("Updated");
    });

    it("throws 403 when teacher does not own quiz", async () => {
      prismaMock.quiz.findUnique.mockResolvedValue(mockQuiz);

      await expect(
        updateQuiz(QUIZ_ID, "other-teacher", { title: "X" })
      ).rejects.toMatchObject({ statusCode: 403 });
    });

    it("throws 404 when quiz not found", async () => {
      prismaMock.quiz.findUnique.mockResolvedValue(null);

      await expect(
        updateQuiz("bad-id", TEACHER_ID, {})
      ).rejects.toMatchObject({ statusCode: 404 });
    });
  });

  describe("deleteQuiz", () => {
    it("deletes quiz when teacher owns it", async () => {
      prismaMock.quiz.findUnique.mockResolvedValue(mockQuiz);
      prismaMock.quiz.delete.mockResolvedValue(mockQuiz);

      await expect(deleteQuiz(QUIZ_ID, TEACHER_ID)).resolves.toBeDefined();
      expect(prismaMock.quiz.delete).toHaveBeenCalledWith({ where: { id: QUIZ_ID } });
    });

    it("throws 403 when teacher does not own quiz", async () => {
      prismaMock.quiz.findUnique.mockResolvedValue(mockQuiz);

      await expect(deleteQuiz(QUIZ_ID, "intruder")).rejects.toMatchObject({ statusCode: 403 });
    });
  });
});
