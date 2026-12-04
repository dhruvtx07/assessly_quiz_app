import crypto from "crypto";
import prisma from "../../config/db.js";
import { consumeUsage } from "../usage.service.js";
import { AIProviderName, GeneratedQuestion } from "./ai.adapter.js";
import { resolveAIAdapter, tryResolveAIAdapter } from "./ai.factory.js";
import env from "../../config/env.js";
import { AppError } from "../../core/api-error.js";

export interface AIAuthInput {
  userId: string;
  requestId?: string;
  provider?: AIProviderName;
  apiKey?: string;
  model?: string;
  baseUrl?: string;
}

async function trackUsageIfPlatformKey(userId: string, isByoKey: boolean, feature: string) {
  if (isByoKey) return; // BYO-key requests bypass platform usage limits
  try {
    await consumeUsage({ userId, feature, quantity: 1, requestKey: crypto.randomUUID() });
  } catch (err) {
    // If plan limit is exceeded, propagate; if usage feature isn't seeded on plan, allow gracefully
    const msg = (err as Error).message || "";
    if (msg.toLowerCase().includes("limit") || msg.toLowerCase().includes("quota")) {
      throw err;
    }
  }
}

export async function generateQuestions(
  input: AIAuthInput & {
    topic: string;
    count?: number;
    difficulty?: "easy" | "medium" | "hard";
    questionTypes?: string[];
  },
): Promise<{ questions: GeneratedQuestion[]; provider: AIProviderName; isByoKey: boolean }> {
  const { adapter, isByoKey } = resolveAIAdapter({ ...input, requestContext: { userId: input.userId, requestId: input.requestId, operation: "generate_questions" } });
  await trackUsageIfPlatformKey(input.userId, isByoKey, "ai_generation");

  const count = Math.min(Math.max(input.count ?? 5, 1), 20);
  const difficulty = input.difficulty ?? "medium";
  const types = input.questionTypes?.length ? input.questionTypes.join(", ") : "MCQ, TRUE_FALSE, FILL_BLANK";

  const prompt = `Generate ${count} ${difficulty} quiz questions about "${input.topic}".
Allowed question types: ${types}.
Return a JSON object with a single key "questions" containing an array of objects, each with:
- "type": one of "MCQ", "TRUE_FALSE", "FILL_BLANK", "MULTI_SELECT", "SHORT_ANSWER", "NUMERIC"
- "section": short topic sub-section name (string)
- "text": the question prompt (string)
- Keep question text concise and classroom-ready (maximum 500 characters; usually one sentence).
- "options": for MCQ/TRUE_FALSE/MULTI_SELECT, an array of { "text": string, "isCorrect": boolean } (MCQ/TRUE_FALSE must have exactly 1 isCorrect=true; TRUE_FALSE must have 2 options "True" and "False"; MULTI_SELECT has >=1 isCorrect=true). Set null for FILL_BLANK/SHORT_ANSWER/NUMERIC.
- "correctAnswer": string answer for FILL_BLANK/SHORT_ANSWER/NUMERIC, else null.
- "points": integer (default 1).`;

  const parsed = await adapter.generateJSON<{ questions?: GeneratedQuestion[] } | GeneratedQuestion[]>(
    prompt,
    "You are an expert educator creating accurate, unambiguous quiz questions.",
  );

  const rawQuestions = Array.isArray(parsed) ? parsed : (parsed.questions ?? []);
  const questions = rawQuestions.slice(0, count).map((q) => ({
    type: q.type || "MCQ",
    section: q.section || input.topic,
    text: q.text || "",
    options: q.options ?? null,
    correctAnswer: q.correctAnswer ?? null,
    points: Number.isInteger(q.points) && q.points > 0 ? q.points : 1,
  }));

  return { questions, provider: adapter.provider, isByoKey };
}

export async function enhanceQuestion(
  input: AIAuthInput & {
    action: "rephrase" | "generate_answers" | "regenerate";
    question: {
      type: GeneratedQuestion["type"];
      text: string;
      section?: string | null;
      options?: Array<{ text: string; isCorrect: boolean }> | null;
      correctAnswer?: string | null;
      points?: number;
    };
  },
): Promise<{ question: GeneratedQuestion; provider: AIProviderName; isByoKey: boolean }> {
  const { adapter, isByoKey } = resolveAIAdapter({ ...input, requestContext: { userId: input.userId, requestId: input.requestId, operation: `enhance_question:${input.action}` } });
  await trackUsageIfPlatformKey(input.userId, isByoKey, "ai_generation");

  const { action, question } = input;
  const prompt =
    action === "rephrase"
      ? `Rephrase this quiz question text so it is grammatically clear, natural, and concise while strictly preserving its original meaning, subject, and question type.
Question type: ${question.type}
${question.section ? `Section: ${JSON.stringify(question.section)}\n` : ""}Original text: ${JSON.stringify(question.text)}

Rules:
- Keep the exact subject and intent of the original text (do not invent a different topic).
- If the question is a fill-in-the-blank (contains underscores like ___), preserve the blank placeholder.
- Change the wording and/or sentence structure meaningfully; never return the original text verbatim.
- Return a JSON object with a single key "question" containing { "text": "..." }.`
      : `${
          action === "generate_answers"
            ? "Keep the question prompt and generate accurate options (for MCQ/MULTI_SELECT/TRUE_FALSE) or correctAnswer (for FILL_BLANK/SHORT_ANSWER/NUMERIC)."
            : "Generate a brand-new alternative question of the same type and topic/difficulty."
        }
Input question JSON:
${JSON.stringify(question)}

Return a JSON object with a single key "question" containing:
- "type": "${question.type}"
- "section": ${JSON.stringify(question.section ?? null)}
- "text": string
- Keep the rewritten question text concise (maximum 500 characters; do not add explanations or commentary).
- "options": for MCQ/TRUE_FALSE/MULTI_SELECT, array of { "text": string, "isCorrect": boolean }; otherwise null
- "correctAnswer": string for FILL_BLANK/SHORT_ANSWER/NUMERIC; otherwise null
- "points": integer (${question.points ?? 1})`;

  const system = "You are an expert educator refining quiz questions. Follow the requested action exactly and return valid JSON only.";

  const extractQuestion = (raw: unknown): Partial<GeneratedQuestion> | null => {
    if (!raw || typeof raw !== "object") return null;
    if (Array.isArray(raw)) return extractQuestion(raw[0]);
    const record = raw as Record<string, unknown>;
    if (typeof record.question === "string") {
      return { text: record.question };
    }
    if (record.question && typeof record.question === "object" && !Array.isArray(record.question)) {
      return record.question as Partial<GeneratedQuestion>;
    }
    if (Array.isArray(record.questions) && record.questions[0] && typeof record.questions[0] === "object") {
      return record.questions[0] as Partial<GeneratedQuestion>;
    }
    if (
      typeof record.text === "string" ||
      Array.isArray(record.options) ||
      typeof record.correctAnswer === "string"
    ) {
      return record as Partial<GeneratedQuestion>;
    }
    return null;
  };

  const normalizeQuestionText = (value: unknown) =>
    String(value ?? "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "")
      .trim();

  const fallbackRephrase = (text: string) => {
    const value = text.trim();
    const origNorm = normalizeQuestionText(value);
    const blankMatch = value.match(/^(.+?)\s+is called\s+(___+|\.\.\.)\s*$/i);
    if (blankMatch) {
      return `What is the name of ${blankMatch[1].replace(/^[Tt]he\s+/, "the ")} ${blankMatch[2]}?`;
    }
    const whatMatch = value.match(/^What is\s+(.+?)[?]?$/i);
    if (whatMatch) {
      return `Can you identify ${whatMatch[1].replace(/[?]+$/, "")}?`;
    }
    const candidate = value.endsWith("?")
      ? `Which option best answers this question: ${value}`
      : `Select the best answer for: ${value}`;
    if (normalizeQuestionText(candidate) !== origNorm) return candidate;
    return `Answer the following question: ${value}`;
  };

  let extracted = extractQuestion(await adapter.generateJSON<unknown>(prompt, system));

  if (action === "rephrase") {
    const original = normalizeQuestionText(question.text);
    const hasChangedText = (candidate: Partial<GeneratedQuestion> | null) => {
      const text = candidate?.text?.trim() ?? "";
      return text.length > 0 && normalizeQuestionText(text) !== original;
    };

    if (!hasChangedText(extracted)) {
      const retryInstruction =
        "The previous response was unchanged or empty. Rewrite it now with a different sentence structure and different vocabulary. Never return the original text verbatim.";
      extracted = extractQuestion(await adapter.generateJSON<unknown>(`${prompt}\n\n${retryInstruction}`, system));
    }
    if (!hasChangedText(extracted)) {
      extracted = {
        text: fallbackRephrase(question.text),
      };
    }

    return {
      question: {
        type: question.type,
        section: question.section ?? null,
        text: extracted!.text!.trim(),
        options: question.options ?? null,
        correctAnswer: question.correctAnswer ?? null,
        points: question.points ?? 1,
      },
      provider: adapter.provider,
      isByoKey,
    };
  }

  const q = extracted ?? question;
  return {
    question: {
      type: q.type || question.type,
      section: q.section ?? question.section ?? null,
      text: q.text?.trim() || question.text,
      options: q.options ?? question.options ?? null,
      correctAnswer: q.correctAnswer ?? question.correctAnswer ?? null,
      points: Number.isInteger(q.points) && q.points! > 0 ? q.points! : (question.points ?? 1),
    },
    provider: adapter.provider,
    isByoKey,
  };
}

export async function answerFromResource(
  input: AIAuthInput & {
    resourceText: string;
    question?: string;
    mode?: "qa_pairs" | "ask";
    count?: number;
  },
): Promise<{ answer?: string; pairs?: Array<{ question: string; answer: string }>; provider: AIProviderName; isByoKey: boolean }> {
  const { adapter, isByoKey } = resolveAIAdapter({ ...input, requestContext: { userId: input.userId, requestId: input.requestId, operation: "resource_qa" } });
  await trackUsageIfPlatformKey(input.userId, isByoKey, "ai_generation");

  const trimmed = input.resourceText.slice(0, 15000);

  if (input.mode === "ask" && input.question?.trim()) {
    const answer = await adapter.generateText(
      `Resource:\n"""\n${trimmed}\n"""\n\nQuestion: ${input.question.trim()}\n\nAnswer concisely based on the resource above.`,
      "You are a helpful study assistant. Ground your answers in the provided resource.",
    );
    return { answer, provider: adapter.provider, isByoKey };
  }

  const count = Math.min(Math.max(input.count ?? 5, 1), 15);
  const parsed = await adapter.generateJSON<{ pairs: Array<{ question: string; answer: string }> }>(
    `Based on the following study resource, generate ${count} clear question-and-answer pairs for revision.\n\nResource:\n"""\n${trimmed}\n"""\n\nReturn JSON: { "pairs": [{ "question": "...", "answer": "..." }] }`,
    "You are an expert study assistant.",
  );

  return { pairs: parsed.pairs ?? [], provider: adapter.provider, isByoKey };
}

export async function getInsights(
  input: AIAuthInput & {
    role: "STUDENT" | "TEACHER";
    quizId?: string;
  },
) {
  const isTeacher = input.role === "TEACHER";

  // Deterministic analytics computed directly from DB (works even without AI key)
  const where = isTeacher
    ? {
        completedAt: { not: null },
        quiz: { teacherId: input.userId, ...(input.quizId ? { id: input.quizId } : {}) },
      }
    : {
        studentId: input.userId,
        completedAt: { not: null },
        ...(input.quizId ? { quizId: input.quizId } : {}),
      };

  const attempts = await prisma.attempt.findMany({
    where,
    include: {
      quiz: { select: { id: true, title: true, category: true } },
      answers: {
        include: {
          question: { select: { id: true, text: true, section: true, type: true } },
        },
      },
    },
    orderBy: { completedAt: "desc" },
    take: 50,
  });

  const categoryStats = new Map<string, { attempts: number; totalPct: number; totalTime: number }>();
  const topicStats = new Map<string, { answered: number; correct: number; totalTime: number }>();

  let totalTime = 0;
  let totalPct = 0;

  for (const a of attempts) {
    totalPct += a.percentage;
    totalTime += a.timeTaken;
    const cat = a.quiz.category || "General";
    const c = categoryStats.get(cat) ?? { attempts: 0, totalPct: 0, totalTime: 0 };
    c.attempts += 1;
    c.totalPct += a.percentage;
    c.totalTime += a.timeTaken;
    categoryStats.set(cat, c);

    for (const ans of a.answers) {
      const sec = ans.question.section || a.quiz.category || "General";
      const t = topicStats.get(sec) ?? { answered: 0, correct: 0, totalTime: 0 };
      if (ans.isAnswered) {
        t.answered += 1;
        if (ans.isCorrect) t.correct += 1;
      }
      t.totalTime += ans.timeTaken ?? 0;
      topicStats.set(sec, t);
    }
  }

  const areas = Array.from(topicStats.entries()).map(([area, s]) => ({
    area,
    accuracy: s.answered > 0 ? Math.round((s.correct / s.answered) * 100) : 0,
    answered: s.answered,
    avgTimeSeconds: s.answered > 0 ? Math.round(s.totalTime / s.answered) : 0,
  }));

  const strongAreas = areas.filter((a) => a.answered > 0 && a.accuracy >= 70).sort((a, b) => b.accuracy - a.accuracy);
  const weakAreas = areas.filter((a) => a.answered > 0 && a.accuracy < 70).sort((a, b) => a.accuracy - b.accuracy);

  const summary = {
    totalAttempts: attempts.length,
    averagePercentage: attempts.length > 0 ? Math.round((totalPct / attempts.length) * 100) / 100 : 0,
    averageTimeSeconds: attempts.length > 0 ? Math.round(totalTime / attempts.length) : 0,
    strongAreas,
    weakAreas,
    categories: Array.from(categoryStats.entries()).map(([category, s]) => ({
      category,
      attempts: s.attempts,
      averagePercentage: Math.round((s.totalPct / s.attempts) * 100) / 100,
    })),
  };

  let aiNarrative: string | null = null;
  let aiProvider: AIProviderName | null = null;

  const resolved = tryResolveAIAdapter({ ...input, requestContext: { userId: input.userId, requestId: input.requestId, operation: "insights" } });
  if (resolved && attempts.length > 0) {
    try {
      await trackUsageIfPlatformKey(input.userId, resolved.isByoKey, "ai_insights");
      aiNarrative = await resolved.adapter.generateText(
        `Role: ${input.role}\nPerformance summary: ${JSON.stringify(summary)}\n\nProvide 3 concise, actionable bullet points highlighting strengths, weak areas, and study/teaching recommendations.`,
        "You are an insightful educational coach.",
      );
      aiProvider = resolved.adapter.provider;
    } catch {
      // Fallback gracefully to deterministic stats
    }
  }

  return { summary, aiNarrative, aiProvider };
}

export async function chatQuizFinder(
  input: AIAuthInput & {
    message: string;
  },
) {
  const quizzes = await prisma.quiz.findMany({
    where: { isPublished: true },
    select: {
      id: true,
      title: true,
      description: true,
      category: true,
      quizMode: true,
      _count: { select: { questions: true, attempts: { where: { completedAt: { not: null } } } } },
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  const terms = input.message
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length > 2);

  const matched = quizzes
    .filter((q) => {
      const hay = `${q.title} ${q.description ?? ""} ${q.category ?? ""}`.toLowerCase();
      return terms.length === 0 || terms.some((t) => hay.includes(t));
    })
    .slice(0, 5);

  const recommendations = (matched.length > 0 ? matched : quizzes.slice(0, 3)).map((q) => ({
    id: q.id,
    title: q.title,
    category: q.category,
    questionCount: q._count.questions,
    attemptCount: q._count.attempts,
  }));

  const resolved = tryResolveAIAdapter({ ...input, requestContext: { userId: input.userId, requestId: input.requestId, operation: "quiz_finder_chat" } });
  let reply =
    recommendations.length > 0
      ? `Here are the best matching quizzes I found for "${input.message}":`
      : "No published quizzes matched your query yet.";

  if (resolved) {
    try {
      await trackUsageIfPlatformKey(input.userId, resolved.isByoKey, "ai_chat");
      reply = await resolved.adapter.generateText(
        `User asked: "${input.message}"\nAvailable quizzes: ${JSON.stringify(recommendations)}\n\nRespond briefly and helpfully recommending the best matching quizzes from the list.`,
        `You are ${env.BRAND_NAME} Assistant, helping users find quizzes.`,
      );
    } catch {
      // Fall back to deterministic reply
    }
  }

  return { reply, quizzes: recommendations };
}
