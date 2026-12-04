import prisma from "../../config/db.js";
import logger from "../../utils/logger.js";

export interface AIRequestContext {
  userId?: string;
  requestId?: string;
  operation?: string;
}

export interface AIRequestLogInput {
  context?: AIRequestContext;
  provider: string;
  model?: string;
  method: string;
  url: string;
  params?: unknown;
  requestBody?: unknown;
  responseBody?: unknown;
  responseHeaders?: unknown;
  statusCode?: number;
  success: boolean;
  retryCount?: number;
  errorCode?: string;
  errorMessage?: string;
  durationMs: number;
  startedAt: Date;
  completedAt: Date;
}

/** Persist an AI provider exchange without allowing logging failures to break the request. */
export async function persistAIRequestLog(input: AIRequestLogInput): Promise<void> {
  try {
    await prisma.aiRequestLog.create({
      data: {
        userId: input.context?.userId,
        requestId: input.context?.requestId,
        operation: input.context?.operation ?? "unknown",
        provider: input.provider,
        model: input.model,
        method: input.method,
        url: input.url,
        params: input.params as never,
        requestBody: input.requestBody as never,
        responseBody: input.responseBody as never,
        responseHeaders: input.responseHeaders as never,
        statusCode: input.statusCode,
        success: input.success,
        retryCount: input.retryCount ?? 0,
        errorCode: input.errorCode,
        errorMessage: input.errorMessage,
        durationMs: Math.max(0, Math.round(input.durationMs)),
        startedAt: input.startedAt,
        completedAt: input.completedAt,
      },
    });
  } catch (error) {
    // Observability must never turn a successful provider response into a 500.
    logger.error({ err: error, provider: input.provider, operation: input.context?.operation }, "AI request audit write failed");
  }
}

export function redactProviderUrl(rawUrl: string): string {
  try {
    const url = new URL(rawUrl);
    for (const key of ["key", "api_key", "apiKey", "token", "access_token"]) {
      if (url.searchParams.has(key)) url.searchParams.set(key, "[REDACTED]");
    }
    return url.toString();
  } catch {
    return rawUrl.replace(/([?&](?:key|api[_-]?key|token|access_token)=)[^&]*/gi, "$1[REDACTED]");
  }
}

export function parseProviderBody(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return raw;
  }
}
