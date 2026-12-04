import { Router } from "express";
import { z } from "zod";
import * as aiController from "../controllers/ai.controller.js";
import { authenticate, requireRole } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";

const router = Router();

const byoConfig = {
  provider: z.enum(["gemini", "openai"]).optional(),
  apiKey: z.string().max(300).optional(),
  model: z.string().max(100).optional(),
  baseUrl: z.string().url().optional(),
};

const generateQuestionsSchema = z.object({
  topic: z.string().min(1, "Topic is required").max(300),
  count: z.number().int().min(1).max(20).optional(),
  difficulty: z.enum(["easy", "medium", "hard"]).optional(),
  questionTypes: z.array(z.string()).optional(),
  ...byoConfig,
});

const enhanceQuestionSchema = z.object({
  action: z.enum(["rephrase", "generate_answers", "regenerate"]),
  question: z.object({
    type: z.enum(["MCQ", "TRUE_FALSE", "FILL_BLANK", "MULTI_SELECT", "SHORT_ANSWER", "NUMERIC"]),
    text: z.string().min(1).max(5000),
    section: z.string().max(120).optional().nullable(),
    options: z.array(z.object({ text: z.string(), isCorrect: z.boolean() })).optional().nullable(),
    correctAnswer: z.string().max(2000).optional().nullable(),
    points: z.number().int().positive().optional(),
  }),
  ...byoConfig,
});

const resourceQASchema = z.object({
  resourceText: z.string().min(10, "Provide at least 10 characters of resource text").max(30000),
  question: z.string().max(500).optional(),
  mode: z.enum(["qa_pairs", "ask"]).optional(),
  count: z.number().int().min(1).max(15).optional(),
  ...byoConfig,
});

const insightsSchema = z.object({
  quizId: z.string().uuid().optional(),
  ...byoConfig,
});

const chatSchema = z.object({
  message: z.string().min(1, "Message is required").max(500),
  ...byoConfig,
});

router.post("/generate-questions", authenticate, requireRole("TEACHER"), validate(generateQuestionsSchema), aiController.generateQuestions);
router.post("/enhance-question", authenticate, requireRole("TEACHER"), validate(enhanceQuestionSchema), aiController.enhanceQuestion);
router.post("/resource-qa", authenticate, validate(resourceQASchema), aiController.resourceQA);
router.post("/insights", authenticate, validate(insightsSchema), aiController.insights);
router.post("/chat", authenticate, validate(chatSchema), aiController.chat);

export default router;
