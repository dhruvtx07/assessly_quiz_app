type AIProvider = "gemini" | "openai";

const envFlag = (value: unknown, fallback = false) => {
  if (value === undefined || value === "") return fallback;
  return String(value).toLowerCase() === "true";
};

const configuredProvider = String(import.meta.env.VITE_AI_PROVIDER ?? "gemini").toLowerCase();

/** Frontend-only rollout switches. Backend keys and model configuration stay server-side. */
export const aiFrontendConfig = {
  showStudyQA: envFlag(import.meta.env.VITE_ENABLE_AI_STUDY_QA),
  enableBYOK: envFlag(import.meta.env.VITE_ENABLE_AI_BYOK),
  enableModelSelection: envFlag(import.meta.env.VITE_ENABLE_AI_MODEL_SELECTION),
  enableQuizModeSelection: envFlag(import.meta.env.VITE_ENABLE_QUIZ_MODE_SELECTION),
  enableQuizFinder: envFlag(import.meta.env.VITE_ENABLE_QUIZ_FINDER_AI),
  provider: (configuredProvider === "openai" ? "openai" : "gemini") as AIProvider,
};

export type { AIProvider };
