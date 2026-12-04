import { z } from "zod";
import fs from "node:fs";
import path from "node:path";

const boolFromEnv = z.preprocess((value) => {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") return value.toLowerCase() === "true";
  return false;
}, z.boolean());

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  // Database — root-repo style discrete settings. DATABASE_URL (if set) wins;
  // otherwise it is composed from the DB_* parts for Prisma + the app.
  DATABASE_URL: z.string().optional(),
  DB_HOST: z.string().default("localhost"),
  DB_PORT: z.coerce.number().default(3306),
  DB_USER: z.string().default("root"),
  DB_PASSWORD: z.string().default(""),
  DB_NAME: z.string().default("quiz_app"),
  // mariadb/mysql → mysql provider; postgres/postgresql → postgresql provider
  DB_DIALECT: z.enum(["mysql", "mariadb", "postgres", "postgresql"]).default("mariadb"),
  DB_LOG_QUERIES: boolFromEnv.default(false),
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  JWT_EXPIRES_IN: z.string().default("7d"),
  JWT_ACCESS_SECRET: z.string().min(32, "JWT_ACCESS_SECRET must be at least 32 characters").default("amber_local_access_secret_0123456789abcdef0123"),
  JWT_REFRESH_SECRET: z.string().min(32, "JWT_REFRESH_SECRET must be at least 32 characters").default("amber_local_refresh_secret_0123456789abcdef0123"),
  ACCESS_TOKEN_TTL_MINUTES: z.coerce.number().positive().default(15),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().positive().default(7),
  EMAIL_VERIFICATION_TTL_HOURS: z.coerce.number().positive().default(24),
  PASSWORD_RESET_TTL_HOURS: z.coerce.number().positive().default(1),
  FRONTEND_URL: z.string().default("http://localhost:5173"),
  // Public share links. The secret falls back to JWT_ACCESS_SECRET so existing
  // installs keep working without new .env entries; set a separate secret to
  // be able to revoke all share links by rotating it.
  SHARE_TOKEN_SECRET: z.string().min(32).optional(),
  SHARE_TOKEN_TTL_DAYS: z.coerce.number().positive().default(30),
  // Mail — Brevo SMTP (auth-service parity). SMTP_HOST/SMTP_PORT optionally
  // override the Brevo relay defaults; auth uses BREVO_SMTP_USER/KEY.
  SMTP_HOST: z.string().default(""),
  SMTP_PORT: z.coerce.number().default(587),
  BREVO_SMTP_USER: z.string().default(""),
  BREVO_SMTP_KEY: z.string().default(""),
  BRAND_NAME: z.string().trim().min(1).default("AssessLy"),
  BRAND_PRIMARY_COLOR: z.string().regex(/^#[0-9a-f]{6}$/i, "BRAND_PRIMARY_COLOR must be a 6-digit hex color").default("#E8752E"),
  BRAND_SURFACE_COLOR: z.string().regex(/^#[0-9a-f]{6}$/i, "BRAND_SURFACE_COLOR must be a 6-digit hex color").default("#111111"),
  BRAND_BACKGROUND_COLOR: z.string().regex(/^#[0-9a-f]{6}$/i, "BRAND_BACKGROUND_COLOR must be a 6-digit hex color").default("#F5F5F5"),
  BRAND_TEXT_COLOR: z.string().regex(/^#[0-9a-f]{6}$/i, "BRAND_TEXT_COLOR must be a 6-digit hex color").default("#171717"),
  BRAND_MUTED_COLOR: z.string().regex(/^#[0-9a-f]{6}$/i, "BRAND_MUTED_COLOR must be a 6-digit hex color").default("#737373"),
  MAIL_FROM_NAME: z.string().trim().min(1).default("AssessLy"),
  MAIL_FROM_ADDRESS: z.string().trim().email().default("no-reply@assessly.local"),
  EMAIL_SUBJECT_VERIFY: z.string().trim().min(1).default("Verify your email"),
  EMAIL_SUBJECT_PASSWORD_RESET: z.string().trim().min(1).default("Reset your password"),
  EMAIL_SUBJECT_QUIZ_INVITE: z.string().trim().min(1).default("Quiz invitation"),
  // comma-separated recipients for ops error alerts (5xx, crashes) — empty disables
  ERROR_EMAIL_TO: z.string().default(""),
  // Google OAuth (empty client id = Google sign-in disabled)
  GOOGLE_CLIENT_ID: z.string().default(""),
  GOOGLE_CLIENT_SECRET: z.string().default(""),
  GOOGLE_REDIRECT_URI: z.string().default(""),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  // File logging: app.log (everything) + error.log (error+) under this dir.
  // Relative paths resolve from the backend/ folder; empty disables file logs.
  LOGS_DIR: z.string().default("logs"),
  PORT: z.coerce.number().default(3000),
  CORS_ORIGIN: z.string().default("http://localhost:5173"),
  TRUST_PROXY: boolFromEnv.default(false),
  JSON_BODY_LIMIT: z.string().default("1mb"),
  URLENCODED_BODY_LIMIT: z.string().default("1mb"),
  API_RATE_LIMIT_WINDOW_MS: z.coerce.number().positive().default(60_000),
  API_RATE_LIMIT_MAX: z.coerce.number().positive().default(120),
  AUTH_RATE_LIMIT_WINDOW_MS: z.coerce.number().positive().default(15 * 60_000),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().positive().default(10),
  AUTH_RATE_LIMIT_MAX_GENERAL: z.coerce.number().positive().default(30),
  UPLOAD_RATE_LIMIT_WINDOW_MS: z.coerce.number().positive().default(60_000),
  UPLOAD_RATE_LIMIT_MAX: z.coerce.number().positive().default(20),
  UPLOAD_DIR: z.string().default("uploads"),
  // Maximum size (in MB) for a single uploaded image.
  UPLOAD_MAX_SIZE_MB: z.coerce.number().positive().default(5),
  // Usage quotas / subscriptions (root-repo parity)
  USAGE_TIMEZONE: z.string().default("Asia/Kolkata"),
  USAGE_PERIOD_MODE: z.enum(["anchored", "calendar"]).default("anchored"),
  USAGE_DIRECT_CONSUME_ENABLED: boolFromEnv.default(true),
  PAYMENT_PROVIDER: z.string().default("manual"),
  PAYMENT_WEBHOOK_SECRET: z.string().default("dev_webhook_secret_change_me_0123456789"),
  // AI provider configuration (optional — BYO key also supported per-request)
  AI_PROVIDER: z.enum(["gemini", "openai"]).default("gemini"),
  GEMINI_API_KEY: z.string().default(""),
  GEMINI_MODEL: z.string().default(""),
  OPENAI_API_KEY: z.string().default(""),
  OPENAI_MODEL: z.string().default(""),
});

const parsed = envSchema.parse(process.env);

const DB_PROVIDER: "mysql" | "postgresql" =
  parsed.DB_DIALECT === "postgres" || parsed.DB_DIALECT === "postgresql" ? "postgresql" : "mysql";

/** Composed from DB_* when DATABASE_URL is not set (root-repo parity). */
const DATABASE_URL =
  parsed.DATABASE_URL ??
  `${DB_PROVIDER}://${encodeURIComponent(parsed.DB_USER)}:${encodeURIComponent(parsed.DB_PASSWORD)}@${parsed.DB_HOST}:${parsed.DB_PORT}/${parsed.DB_NAME}`;

const env = {
  ...parsed,
  MAIL_FROM: `${parsed.MAIL_FROM_NAME} <${parsed.MAIL_FROM_ADDRESS}>`,
  DATABASE_URL,
  DB_PROVIDER,
  SHARE_TOKEN_SECRET: parsed.SHARE_TOKEN_SECRET ?? parsed.JWT_ACCESS_SECRET,
  // Resolve once, relative to the backend working directory, and create it so
  // multer's diskStorage never fails with ENOENT on the first upload.
  UPLOAD_DIR: path.isAbsolute(parsed.UPLOAD_DIR)
    ? parsed.UPLOAD_DIR
    : path.resolve(process.cwd(), parsed.UPLOAD_DIR),
};

fs.mkdirSync(env.UPLOAD_DIR, { recursive: true });

// The Prisma engine reads process.env.DATABASE_URL directly (schema: env("DATABASE_URL")).
// Publish the composed URL so the DB_* block alone is sufficient everywhere
// (app, seed, scripts) — an explicitly exported DATABASE_URL still wins.
if (!process.env.DATABASE_URL) {
  process.env.DATABASE_URL = DATABASE_URL;
}

export default env;
