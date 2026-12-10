const API_BASE = `${import.meta.env.VITE_API_URL ?? ""}`;
const API_TIMEOUT_MS = Number(import.meta.env.VITE_API_TIMEOUT_MS ?? 10000);

let unauthorizedHandler: (() => void) | null = null;
let refreshPromise: Promise<RefreshResult> | null = null;

type RefreshResult = "refreshed" | "rate_limited" | "failed";

export class ApiError extends Error {
  status?: number;
  code?: string;
  details?: unknown;
  requestId?: string;

  constructor(message: string, status?: number, code?: string, details?: unknown, requestId?: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
  }
}

/** Auth failures are handled by the session guard; callers should not show a
 * second generic "load failed" toast while the app redirects to sign-in. */
export function isUnauthorizedError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

interface RequestOptions extends RequestInit {
  body?: BodyInit | Record<string, unknown> | null;
  /** internal: marks a replayed request after a successful token refresh */
  _isRetry?: boolean;
}

// Paths that must never trigger the refresh-retry loop.
const REFRESH_EXCLUDED = [
  "/auth/login",
  "/auth/register",
  "/auth/refresh",
  "/auth/logout",
];

const isSessionBootstrap = (path: string): boolean => path.startsWith("/auth/me");

/** Try to rotate the session via the httpOnly refresh cookie. */
async function performRefresh(): Promise<RefreshResult> {
  try {
    const res = await fetch(`${API_BASE}/auth/refresh`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
    });
    if (res.ok) return "refreshed";
    if (res.status === 429) return "rate_limited";
    return "failed";
  } catch {
    return "failed";
  }
}

/**
 * Every request that observes an expired access token shares one refresh call.
 * Without this lock, parallel requests can rotate the same refresh token and
 * make a legitimate session look like a token-reuse attack.
 */
function refreshSession(): Promise<RefreshResult> {
  if (!refreshPromise) {
    refreshPromise = performRefresh().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

async function request<T = unknown>(path: string, options: RequestOptions = {}): Promise<T> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), API_TIMEOUT_MS);

  const headers: Record<string, string> = { ...(options.headers as Record<string, string>) };
  if (!(options.body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
  }

  try {
    const res = await fetch(`${API_BASE}${path}`, {
      ...options,
      // Authenticated GETs must never be satisfied by the browser's HTTP
      // cache. A cached /auth/me response can make the app render a stale
      // session while the next protected request correctly returns 401.
      cache: "no-store",
      // Send & receive cookies for every request (cookie-based JWT, Phase 4)
      credentials: "include",
      signal: controller.signal,
      headers,
      body: options.body instanceof FormData ? options.body : options.body ? JSON.stringify(options.body) : undefined,
    });

    const body = await res.json().catch(() => null);

    if (!res.ok) {
      // Access token expired - try one silent refresh, then replay the request.
      if (
        res.status === 401 &&
        !options._isRetry &&
        !REFRESH_EXCLUDED.some((excluded) => path.startsWith(excluded))
      ) {
        const refreshResult = await refreshSession();
        if (refreshResult === "refreshed") {
          return request<T>(path, { ...options, _isRetry: true });
        }
        if (refreshResult === "rate_limited") {
          // Keep the current auth state. A 429 is transient and must not be
          // converted into a logout just because the access token expired.
          throw new ApiError("Session renewal is temporarily rate limited. Please retry shortly.", 429, "TOO_MANY_REQUESTS");
        }
      }

      const error = new ApiError(
        body?.error?.message || body?.message || `Request failed (${res.status})`,
        res.status,
        body?.error?.code,
        body?.error?.details,
        body?.meta?.requestId,
      );

      if (
        res.status === 401 &&
        !REFRESH_EXCLUDED.some((excluded) => path.startsWith(excluded))
      ) {
        // Session bootstrap handles its own 401 and redirects quietly. Other
        // protected requests notify the app so it can clear stale UI state.
        if (!isSessionBootstrap(path)) unauthorizedHandler?.();
      }

      throw error;
    }

    if (res.status === 204) {
      return undefined as T;
    }

    const contentType = res.headers.get("content-type") ?? "";
    if (!contentType.includes("application/json")) {
      return undefined as T;
    }

    // Shared response envelope: { success, message, data, meta }
    return (body?.data ?? body) as T;
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new ApiError("Request timed out. Please try again.");
    }

    throw error;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export const api = {
  get: <T = unknown>(path: string) => request<T>(path),
  post: <T = unknown>(path: string, body?: Record<string, unknown>) => request<T>(path, { method: "POST", body }),
  put: <T = unknown>(path: string, body?: Record<string, unknown>) => request<T>(path, { method: "PUT", body }),
  patch: <T = unknown>(path: string, body?: Record<string, unknown>) => request<T>(path, { method: "PATCH", body }),
  delete: <T = unknown>(path: string) => request<T>(path, { method: "DELETE" }),
  upload: <T = unknown>(path: string, formData: FormData) => request<T>(path, { method: "POST", body: formData }),
  downloadText: async (path: string, isRetry = false): Promise<Blob> => {
    const res = await fetch(`${API_BASE}${path}`, { credentials: "include", cache: "no-store" });
    if (res.status === 401 && !isRetry && !REFRESH_EXCLUDED.some((excluded) => path.startsWith(excluded))) {
      const refreshResult = await refreshSession();
      if (refreshResult === "refreshed") {
        return api.downloadText(path, true);
      }
      if (refreshResult === "rate_limited") {
        throw new ApiError("Session renewal is temporarily rate limited. Please retry shortly.", 429, "TOO_MANY_REQUESTS");
      }
    }
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      const error = new ApiError(
        body?.error?.message || body?.message || `Download failed (${res.status})`,
        res.status,
        body?.error?.code,
        body?.error?.details,
        body?.meta?.requestId,
      );
      if (res.status === 401 && !REFRESH_EXCLUDED.some((excluded) => path.startsWith(excluded))) {
        if (!isSessionBootstrap(path)) unauthorizedHandler?.();
      }
      throw error;
    }
    return res.blob();
  },
};

