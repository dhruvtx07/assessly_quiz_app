export type AIProviderName = "gemini" | "openai";

export interface GeneratedQuestion {
  type: "MCQ" | "TRUE_FALSE" | "FILL_BLANK" | "MULTI_SELECT" | "SHORT_ANSWER" | "NUMERIC";
  section?: string | null;
  text: string;
  options?: Array<{ text: string; isCorrect: boolean }> | null;
  correctAnswer?: string | null;
  points: number;
}

export interface AIProviderConfig {
  apiKey: string;
  model?: string;
  baseUrl?: string;
  requestContext?: {
    userId?: string;
    requestId?: string;
    operation?: string;
  };
}

/**
 * Adapter interface so AI providers (Gemini, OpenAI, Groq, etc.)
 * can be swapped or selected at runtime via BYO key or server config.
 */
export interface AIProviderAdapter {
  readonly provider: AIProviderName;
  generateText(prompt: string, systemPrompt?: string): Promise<string>;
  generateJSON<T>(prompt: string, systemPrompt?: string): Promise<T>;
}

export function extractJsonPayload<T>(raw: string): T {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  return JSON.parse(cleaned) as T;
}
