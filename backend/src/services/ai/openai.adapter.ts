import { AppError } from "../../middleware/errorHandler.js";
import { AIProviderAdapter, AIProviderConfig, extractJsonPayload } from "./ai.adapter.js";
import { parseProviderBody, persistAIRequestLog, redactProviderUrl } from "./ai-request-log.service.js";

export class OpenAIAdapter implements AIProviderAdapter {
  readonly provider = "openai" as const;
  private readonly apiKey: string;
  private readonly model: string;
  private readonly baseUrl: string;
  private readonly requestContext: AIProviderConfig["requestContext"];

  constructor(config: AIProviderConfig) {
    this.apiKey = config.apiKey;
    if (!config.model?.trim()) throw new AppError("OPENAI_MODEL is not configured", 500);
    this.model = config.model.trim();
    this.baseUrl = (config.baseUrl || "https://api.openai.com/v1").replace(/\/$/, "");
    this.requestContext = config.requestContext;
  }

  async generateText(prompt: string, systemPrompt?: string): Promise<string> {
    const messages: Array<{ role: "system" | "user"; content: string }> = [];
    if (systemPrompt) messages.push({ role: "system", content: systemPrompt });
    messages.push({ role: "user", content: prompt });

    const body = { model: this.model, messages, temperature: 0.75 };
    const url = `${this.baseUrl}/chat/completions`;
    const startedAt = new Date();
    const startedMs = Date.now();
    let statusCode: number | undefined;
    let logged = false;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify(body),
      });
      statusCode = res.status;
      const raw = await res.text().catch(() => "");
      const responseBody = parseProviderBody(raw);
      const responseHeaders = Object.fromEntries(res.headers.entries());
      const providerText = (responseBody as { choices?: Array<{ message?: { content?: string } }> })
        ?.choices?.[0]?.message?.content;
      const providerError = !res.ok
        ? `OpenAI-compatible API error (${res.status}): ${raw.slice(0, 200)}`
        : !providerText
          ? "AI provider returned an empty response"
          : undefined;
      await persistAIRequestLog({
        context: this.requestContext,
        provider: this.provider,
        model: this.model,
        method: "POST",
        url: redactProviderUrl(url),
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
      return providerText as string;
    } catch (error) {
      if (!logged) {
        await persistAIRequestLog({
          context: this.requestContext,
          provider: this.provider,
          model: this.model,
          method: "POST",
          url: redactProviderUrl(url),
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
