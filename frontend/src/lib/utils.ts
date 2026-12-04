import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

const DEFAULT_MAX_UPLOAD_SIZE_MB = 5;
const configuredMaxUploadSizeMb = Number(import.meta.env.VITE_UPLOAD_MAX_SIZE_MB);

/** Kept in sync with the backend's UPLOAD_MAX_SIZE_MB setting. */
export const MAX_UPLOAD_SIZE_MB =
  Number.isFinite(configuredMaxUploadSizeMb) && configuredMaxUploadSizeMb > 0
    ? configuredMaxUploadSizeMb
    : DEFAULT_MAX_UPLOAD_SIZE_MB;

export const MAX_UPLOAD_SIZE_BYTES = Math.round(MAX_UPLOAD_SIZE_MB * 1024 * 1024);

export function formatTime(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function formatDate(dateString: string): string {
  return new Date(dateString).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Uploads are stored as root-relative paths (/uploads/<file>). In development
 * the Vite proxy masks this, but in production the API may live on another
 * origin, so prefix the backend origin explicitly.
 */
export function assetUrl(url?: string | null): string | undefined {
  if (!url) return undefined;
  if (/^(https?:|data:|blob:)/i.test(url)) return url;
  if (url.startsWith("/uploads/")) {
    const base = (import.meta.env.VITE_BACKEND_URL ?? "").replace(/\/$/, "");
    return `${base}${url}`;
  }
  return url;
}
