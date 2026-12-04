import { Router } from "express";
import { z } from "zod";
import * as questionController from "../controllers/question.controller.js";
import { authenticate, requireRole } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";

const router = Router();

const questionOptionSchema = z.object({
  text: z.string().max(2000),
  isCorrect: z.boolean(),
  imageUrl: z.union([z.string().url(), z.string().startsWith("/uploads/")]).optional().nullable(),
});

const questionShape = z.object({
  id: z.string().uuid().optional(),
  type: z.enum(["MCQ", "TRUE_FALSE", "FILL_BLANK", "MULTI_SELECT", "SHORT_ANSWER", "NUMERIC"]),
  section: z.string().max(120).optional().nullable(),
  text: z.string().min(1, "Question text is required").max(5000),
  imageUrl: z.union([z.string().url(), z.string().startsWith("/uploads/")]).optional().nullable(),
  options: z.array(questionOptionSchema).max(10).optional().nullable(),
  correctAnswer: z.string().max(2000).optional().nullable(),
  points: z.number().int().positive().default(1),
  negativePoints: z.number().min(0).max(100).default(0),
});

interface QuestionLike {
  type: string;
  text: string;
  options?: Array<{ text: string; isCorrect: boolean }> | null;
  correctAnswer?: string | null;
  points: number;
}

/** Type-aware meaning checks — the service repeats these so direct calls are safe. */
function questionIssues(value: QuestionLike): Array<{ path: Array<string | number>; message: string }> {
  const issues: Array<{ path: Array<string | number>; message: string }> = [];
  if (!value.text.trim()) issues.push({ path: ["text"], message: "Question text is required" });
  if (value.points < 1) issues.push({ path: ["points"], message: "Points must be at least 1" });

  if (value.type === "FILL_BLANK" || value.type === "SHORT_ANSWER" || value.type === "NUMERIC") {
    if (!value.correctAnswer || !value.correctAnswer.trim()) {
      issues.push({ path: ["correctAnswer"], message: "This question type requires a correct answer" });
    }
    if (value.type === "NUMERIC" && value.correctAnswer && Number.isNaN(Number(value.correctAnswer.trim()))) {
      issues.push({ path: ["correctAnswer"], message: "Numeric questions require a valid number" });
    }
    return issues;
  }

  const options = value.options ?? [];
  if (options.length < 2 || (value.type === "TRUE_FALSE" && options.length !== 2)) {
    issues.push({
      path: ["options"],
      message: value.type === "TRUE_FALSE" ? "True/False questions require exactly 2 options" : "At least 2 options are required",
    });
  }
  if (options.some((option) => !option.text.trim())) {
    issues.push({ path: ["options"], message: "Every option needs text" });
  }
  const correctCount = options.filter((option) => option.isCorrect).length;
  if (value.type === "MULTI_SELECT") {
    if (correctCount < 1) {
      issues.push({ path: ["options"], message: "At least one option must be marked correct" });
    }
  } else if (correctCount !== 1) {
    issues.push({ path: ["options"], message: "Exactly one option must be marked correct" });
  }
  return issues;
}

const addQuestionSchema = questionShape.superRefine((value, ctx) => {
  for (const issue of questionIssues(value)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: issue.path, message: issue.message });
  }
});

const updateQuestionSchema = questionShape.partial();

const bulkSaveSchema = z
  .object({
    questions: z.array(questionShape).max(200),
  })
  .superRefine((value, ctx) => {
    value.questions.forEach((question, index) => {
      for (const issue of questionIssues(question)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["questions", index, ...issue.path],
          message: issue.message,
        });
      }
    });
    const ids = value.questions.map((question) => question.id).filter(Boolean);
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["questions"], message: "Duplicate question ids in payload" });
    }
  });

const reorderSchema = z.object({
  questionIds: z.array(z.string().uuid()),
});

router.post("/:quizId/questions", authenticate, requireRole("TEACHER"), validate(addQuestionSchema), questionController.add);
router.put("/:quizId/questions", authenticate, requireRole("TEACHER"), validate(bulkSaveSchema), questionController.saveAll);
router.put("/questions/:id", authenticate, requireRole("TEACHER"), validate(updateQuestionSchema), questionController.update);
router.delete("/questions/:id", authenticate, requireRole("TEACHER"), questionController.remove);
router.patch("/:quizId/questions/reorder", authenticate, requireRole("TEACHER"), validate(reorderSchema), questionController.reorder);

export default router;
