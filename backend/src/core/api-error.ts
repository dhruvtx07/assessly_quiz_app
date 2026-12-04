/**
 * Shared API error primitives for the unified backend contract.
 * Amber keeps `AppError` as the legacy-style error thrown by existing services,
 * implemented as a subclass of `ApiError` so the central handler can treat both
 * through a single type.
 */

export class ApiError extends Error {
  status: number;
  code: string;
  details: unknown;

  constructor(status: number, code: string, message: string, details: unknown = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
    Object.setPrototypeOf(this, ApiError.prototype);
  }
}

export class AppError extends ApiError {
  statusCode: number;
  isOperational: boolean;

  constructor(message: string, statusCode: number, code?: string, details?: unknown) {
    super(statusCode, code ?? `HTTP_${statusCode}`, message, details);
    this.statusCode = statusCode;
    this.isOperational = true;
    this.name = "AppError";
    Object.setPrototypeOf(this, AppError.prototype);
  }
}

export const badRequest = (message = "Bad request", details?: unknown) => new ApiError(400, "BAD_REQUEST", message, details);
export const unauthorized = (message = "Unauthorized") => new ApiError(401, "UNAUTHORIZED", message);
export const forbidden = (code: string, message: string) => new ApiError(403, code, message);
export const notFound = (message = "Resource not found") => new ApiError(404, "NOT_FOUND", message);
export const conflict = (message: string) => new ApiError(409, "CONFLICT", message);
export const tooManyRequests = (message = "Too many requests, try again later") => new ApiError(429, "TOO_MANY_REQUESTS", message);
export const validationError = (message = "Validation failed", details?: unknown) => new ApiError(422, "VALIDATION_ERROR", message, details);
export const internalError = (message = "Internal server error") => new ApiError(500, "INTERNAL_ERROR", message);
export const serviceUnavailable = (message = "Service unavailable") => new ApiError(503, "SERVICE_UNAVAILABLE", message);
