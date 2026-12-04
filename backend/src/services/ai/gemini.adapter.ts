import { AppError } from "../../middleware/errorHandler.js";
import { AIProviderAdapter, AIProviderConfig, extractJsonPayload } from "./ai.adapter.js";
import { parseProviderBody, persistAIRequestLog, redactProviderUrl } from "./ai-request-log.service.js";

export class GeminiAdapter implements AIProviderAdapter {
  readonly provider = "gemini" as const;
  private readonly apiKey: string;
  private readonly model: string;
  private readonly requestContext: AIProviderConfig["requestContext"];

  constructor(config: AIProviderConfig) {
    this.apiKey = config.apiKey;
    if (!config.model?.trim()) throw new AppError("GEMINI_MODEL is not configured", 500);
    this.model = config.model.trim();
    this.requestContext = config.requestContext;
  }

  async generateText(prompt: string, systemPrompt?: string): Promise<string> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent?key=${encodeURIComponent(this.apiKey)}`;
    const body: Record<string, unknown> = {
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.75, topP: 0.9 },
    };
    if (systemPrompt) {
      body.systemInstruction = { parts: [{ text: systemPrompt }] };
    }

    const startedAt = new Date();
    const startedMs = Date.now();
    const safeUrl = redactProviderUrl(url);
    let statusCode: number | undefined;
    let logged = false;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      statusCode = res.status;
      const raw = await res.text().catch(() => "");
      const responseBody = parseProviderBody(raw);
      const responseHeaders = Object.fromEntries(res.headers.entries());
      const candidateText = (responseBody as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> })
        ?.candidates?.[0]?.content?.parts?.[0]?.text;
      const providerError = !res.ok
        ? `Gemini API error (${res.status}): ${raw.slice(0, 200)}`
        : !candidateText
          ? "Gemini returned an empty response"
          : undefined;
      await persistAIRequestLog({
        context: this.requestContext,
        provider: this.provider,
        model: this.model,
        method: "POST",
        url: safeUrl,
        params: { model: this.model },
        requestBody: body,
        responseBody,
        responseHeaders,
        statusCode,
        success: !providerError,
        errorCode: providerError ? (res.ok ? "EMPTY_RESPONSE" : "PROVIDER_ERROR") : undefined,
        errorMessage: providerError,
        durationMs: Date.now() - startedMs,
        startedAt,
        completedAt: new Date(),
      });
      logged = true;
      if (providerError) throw new AppError(providerError, 502);
      return candidateText as string;
    } catch (error) {
      if (!logged) {
        await persistAIRequestLog({
          context: this.requestContext,
          provider: this.provider,
          model: this.model,
          method: "POST",
          url: safeUrl,
          params: { model: this.model },
          requestBody: body,
          statusCode,
          success: false,
          errorCode: error instanceof Error && "code" in error ? String((error as Error & { code?: unknown }).code) : "NETWORK_ERROR",
          errorMessage: error instanceof Error ? error.message : String(error),
          durationMs: Date.now() - startedMs,
          startedAt,
          completedAt: new Date(),
        });
      }
      throw error;
    }
  }

  async generateJSON<T>(prompt: string, systemPrompt?: string): Promise<T> {
    const raw = await this.generateText(
      `${prompt}\n\nRespond ONLY with valid JSON. Do not include markdown fences or commentary.`,
      systemPrompt,
    );
    try {
      return extractJsonPayload<T>(raw);
    } catch {
      throw new AppError("AI returned invalid JSON", 502);
    }
  }
}
