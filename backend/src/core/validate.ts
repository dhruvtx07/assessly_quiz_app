import type { Request, RequestHandler } from "express";
import type { ZodType } from "zod";
import { badRequest } from "./api-error.js";

export interface ValidationIssue {
  field: string;
  message: string;
}

type Parsed<T> = { ok: true; data: T } | { ok: false; message: string; details: ValidationIssue[] };

const run = <T>(schema: ZodType<any, any, any>, value: unknown): Parsed<T> => {
  const result = schema.safeParse(value);
  if (!result.success) {
    const details = result.error.issues.map((issue) => ({ field: issue.path.join("."), message: issue.message }));
    const message = details.map((detail) => detail.message).join("\n") || "Validation failed";
    return { ok: false, message, details };
  }
  return { ok: true, data: result.data as T };
};

const bodyHandler = (schema: ZodType<any, any, any>): RequestHandler => (req, _res, next) => {
  const parsed = run<unknown>(schema, req.body);
  if (!parsed.ok) {
    return next(badRequest(parsed.message, parsed.details));
  }
  req.body = parsed.data;
  next();
};

const queryHandler = (schema: ZodType<any, any, any>): RequestHandler => (req, _res, next) => {
  const parsed = run<unknown>(schema, req.query);
  if (!parsed.ok) {
    return next(badRequest(parsed.message, parsed.details));
  }
  req.validatedQuery = parsed.data as Record<string, unknown>;
  req.query = parsed.data as Request["query"];
  next();
};

const paramsHandler = (schema: ZodType<any, any, any>): RequestHandler => (req, _res, next) => {
  const parsed = run<unknown>(schema, req.params);
  if (!parsed.ok) {
    return next(badRequest(parsed.message, parsed.details));
  }
  req.validatedParams = parsed.data as Record<string, string>;
  next();
};

export const validate: (schema: ZodType<any, any, any>) => RequestHandler = (schema) => bodyHandler(schema);
export const validateQuery: (schema: ZodType<any, any, any>) => RequestHandler = (schema) => queryHandler(schema);
export const validateParams: (schema: ZodType<any, any, any>) => RequestHandler = (schema) => paramsHandler(schema);
