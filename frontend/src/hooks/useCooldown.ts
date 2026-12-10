import { useCallback, useEffect, useState } from "react";
import { ApiError } from "../lib/api";

export interface ThrottleResponse {
  retryAfterSeconds?: number;
  attempts?: number;
  maxAttempts?: number;
}

/** Extracts retryAfterSeconds from a 429 EMAIL_THROTTLE_EXCEEDED ApiError, if present. */
export function extractRetryAfterSeconds(err: unknown): number | null {
  if (err instanceof ApiError && err.details && typeof err.details === "object") {
    const raw = (err.details as Record<string, unknown>).retryAfterSeconds;
    if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
      return Math.ceil(raw);
    }
  }
  return null;
}

export function formatCooldown(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
}

/** Tracks a 1-second countdown timer driven by backend retryAfterSeconds. */
export function useCooldown(initialSeconds = 0) {
  const [secondsLeft, setSecondsLeft] = useState(() =>
    initialSeconds > 0 ? Math.ceil(initialSeconds) : 0
  );

  useEffect(() => {
    if (secondsLeft <= 0) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [secondsLeft]);

  const start = useCallback((seconds: number) => {
    setSecondsLeft(seconds > 0 ? Math.ceil(seconds) : 0);
  }, []);

  return { secondsLeft, start };
}
