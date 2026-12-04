import { AppError } from "../../middleware/errorHandler.js";
import logger from "../../utils/logger.js";
import { AIProviderAdapter, AIProviderName } from "./ai.adapter.js";
import { GeminiAdapter } from "./gemini.adapter.js";
import { OpenAIAdapter } from "./openai.adapter.js";
import type { AIRequestContext } from "./ai-request-log.service.js";

export interface ResolveAIOptions {
  provider?: AIProviderName;
  apiKey?: string;
  model?: string;
  baseUrl?: string;
  requestContext?: AIRequestContext;
}

export interface ResolvedAI {
  adapter: AIProviderAdapter;
  isByoKey: boolean;
}

export function resolveAIAdapter(options: ResolveAIOptions = {}): ResolvedAI {
  const customKey = options.apiKey?.trim();
  const preferredProvider: AIProviderName =
    options.provider ??
    (process.env.AI_PROVIDER === "openai" ? "openai" : "gemini");
  const configuredModel = options.model?.trim() ||
    (preferredProvider === "openai" ? process.env.OPENAI_MODEL?.trim() : process.env.GEMINI_MODEL?.trim());

  if (customKey) {
    const adapter =
      preferredProvider === "openai"
        ? new OpenAIAdapter({ apiKey: customKey, model: configuredModel, baseUrl: options.baseUrl, requestContext: options.requestContext })
        : new GeminiAdapter({ apiKey: customKey, model: configuredModel, requestContext: options.requestContext });
    return { adapter, isByoKey: true };
  }

  const serverGemini = process.env.GEMINI_API_KEY?.trim();
  const serverOpenAI = process.env.OPENAI_API_KEY?.trim();

  if (preferredProvider === "openai" && serverOpenAI) {
    return {
      adapter: new OpenAIAdapter({ apiKey: serverOpenAI, model: configuredModel, baseUrl: options.baseUrl, requestContext: options.requestContext }),
      isByoKey: false,
    };
  }
  if (preferredProvider === "gemini" && serverGemini) {
    return {
      adapter: new GeminiAdapter({ apiKey: serverGemini, model: configuredModel, requestContext: options.requestContext }),
      isByoKey: false,
    };
  }
  if (serverGemini) {
    return { adapter: new GeminiAdapter({ apiKey: serverGemini, model: process.env.GEMINI_MODEL?.trim(), requestContext: options.requestContext }), isByoKey: false };
  }
  if (serverOpenAI) {
    return { adapter: new OpenAIAdapter({ apiKey: serverOpenAI, model: process.env.OPENAI_MODEL?.trim(), requestContext: options.requestContext }), isByoKey: false };
  }

  throw new AppError(
    "No AI API key configured. Provide your own API key (BYO Key) or configure GEMINI_API_KEY / OPENAI_API_KEY on the server.",
    400,
  );
}

export function tryResolveAIAdapter(options: ResolveAIOptions = {}): ResolvedAI | null {
  try {
    return resolveAIAdapter(options);
  } catch {
    return null;
  }
}

/** One-shot startup diagnostic: logs whether server-level AI keys are configured. */
export function logAIConfig(): void {
  const hasGemini = Boolean(process.env.GEMINI_API_KEY?.trim());
  const hasOpenAI = Boolean(process.env.OPENAI_API_KEY?.trim());
  const preferred = process.env.AI_PROVIDER === "openai" ? "openai" : "gemini";

  if (!hasGemini && !hasOpenAI) {
    logger.warn(
      { preferredProvider: preferred, hasGemini, hasOpenAI },
      "AI server key NOT configured (set GEMINI_API_KEY or OPENAI_API_KEY in backend/.env; BYO key still works)",
    );
    return;
  }

  logger.info(
    { preferredProvider: preferred, hasGemini, hasOpenAI },
    "AI server key configured",
  );
}
