import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import nodemailer from "nodemailer";
import env from "../config/env.js";
import logger from "../utils/logger.js";

// Brevo relay defaults (auth-service parity); SMTP_HOST/SMTP_PORT override for
// other providers. Credentials come from BREVO_SMTP_USER / BREVO_SMTP_KEY.
const BREVO_HOST = "smtp-relay.brevo.com";
const BREVO_PORT = 587;

const mailHost = env.SMTP_HOST || BREVO_HOST;
const mailPort = env.SMTP_PORT || BREVO_PORT;

const isMailConfigured = () => Boolean(env.BREVO_SMTP_USER && env.BREVO_SMTP_KEY);

/** Which credential env keys are still empty — surfaced in logs to make misconfig obvious. */
const missingMailKeys = () =>
  [!env.BREVO_SMTP_USER && "BREVO_SMTP_USER", !env.BREVO_SMTP_KEY && "BREVO_SMTP_KEY"].filter(Boolean);

const maskEmail = (value: string) => value.replace(/^(.)(.*)(@.*)$/, (_m, first: string, middle: string, domain: string) =>
  `${first}${"*".repeat(Math.min(middle.length, 4))}${domain}`);

const transporter = isMailConfigured()
  ? nodemailer.createTransport({
      host: mailHost,
      port: mailPort,
      secure: mailPort === 465,
      auth: { user: env.BREVO_SMTP_USER, pass: env.BREVO_SMTP_KEY },
    })
  : null;

/**
 * Startup diagnostics. Called once from app.ts so the very first log lines say
 * whether email can work at all, and (dev only) whether the SMTP credentials
 * actually authenticate — instead of you finding out when a signup silently
 * produces no mail. Never throws.
 */
export async function logMailConfig(): Promise<void> {
  if (!transporter) {
    logger.warn(
      { host: mailHost, port: mailPort, missing: missingMailKeys(), from: env.MAIL_FROM },
      "SMTP NOT configured — verification/reset emails will be SKIPPED. Set BREVO_SMTP_USER + BREVO_SMTP_KEY in backend/.env and restart.",
    );
    return;
  }
  logger.info(
    { host: mailHost, port: mailPort, user: maskEmail(env.BREVO_SMTP_USER), from: env.MAIL_FROM },
    "SMTP configured",
  );

  // Sender sanity check: Brevo only delivers from a verified sender address/
  // domain. With something like "no-reply@localhost" the relay still answers
  // "250 queued", but the message is bounced/dropped afterwards — the classic
  // "logs say sent, inbox is empty" case.
  const fromAddress = env.MAIL_FROM.match(/<([^>]+)>/)?.[1]?.trim() ?? env.MAIL_FROM.trim();
  const fromDomain = fromAddress.split("@")[1]?.toLowerCase() ?? "";
  if (!fromDomain || fromDomain === "localhost" || fromDomain === "example.com" || /\.(local|test|invalid)$/.test(fromDomain)) {
    logger.warn(
      { from: env.MAIL_FROM, fromDomain },
      `MAIL_FROM is not a deliverable sender — Brevo accepts the message (250 queued) but will bounce/drop it. Set MAIL_FROM_NAME/MAIL_FROM_ADDRESS to the exact sender verified in Brevo (Senders & IP → Senders), or use a verified domain for ${env.BRAND_NAME}.`,
    );
  }

  if (env.NODE_ENV === "test") return;
  try {
    await transporter.verify();
    logger.info({ host: mailHost, port: mailPort }, "SMTP connection verified — email delivery is available");
  } catch (err) {
    logger.error(
      { err, host: mailHost, port: mailPort },
      "SMTP connection FAILED — check BREVO_SMTP_KEY, the relay host/port, and that MAIL_FROM is a verified Brevo sender",
    );
  }
}

const buildLink = (pathName: string, token: string) =>
  `${env.FRONTEND_URL}${pathName}?token=${encodeURIComponent(token)}`;

// ── Template loading & rendering (auth-service parity) ───────────────────────
// Templates are standalone HTML files under backend/storage/email-templates/ —
// a dev can open one directly in the browser and see a fully-styled preview
// using the {{placeholder|sample}} fallbacks baked into the file.

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATES_DIR = path.resolve(currentDir, "..", "..", "storage", "email-templates");

const templateCache = new Map<string, string>();

function loadTemplate(name: string): string {
  let template = templateCache.get(name);
  if (!template) {
    const file = path.join(TEMPLATES_DIR, `${name}.html`);
    if (!fs.existsSync(file)) throw new Error(`Email template not found: ${file}`);
    template = fs.readFileSync(file, "utf8");
    templateCache.set(name, template);
  }
  return template;
}

/** Replaces {{key}} with data[key]; `{{key|Sample}}` falls back to the sample when key is absent. */
export function render(templateName: string, data: Record<string, string> = {}): string {
  return loadTemplate(templateName).replace(
    /\{\{\s*([a-zA-Z0-9_]+)\s*(?:\|\s*([^}]*?))?\s*\}\}/g,
    (_match, key: string, fallback?: string) => {
      const value = data[key];
      if (value !== undefined && value !== null) return String(value);
      if (fallback !== undefined) return fallback;
      logger.warn({ templateName, key }, 'email template: no value and no fallback for key');
      return "";
    },
  );
}

const escapeHtml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** Common per-mail data — name/email are user input, always HTML-escaped. */
const userData = (user: { name: string; email: string }) => ({
  name: escapeHtml(user.name),
  email: escapeHtml(user.email),
});

const brandData = () => ({
  brandName: escapeHtml(env.BRAND_NAME),
  primaryColor: env.BRAND_PRIMARY_COLOR,
  surfaceColor: env.BRAND_SURFACE_COLOR,
  backgroundColor: env.BRAND_BACKGROUND_COLOR,
  textColor: env.BRAND_TEXT_COLOR,
  mutedColor: env.BRAND_MUTED_COLOR,
});

/**
 * Fire-and-forget-safe mail sender: when SMTP is not configured (dev) the email
 * is skipped with a log line; delivery errors are logged and never propagated —
 * auth flows must not fail because the mail provider is down.
 *
 * Every attempt is logged (info → success with provider messageId, warn → skip
 * with the missing env keys, error → failure with the SMTP error), so "no email
 * arrived" is always traceable from the server console/`storage/logs/app.log`.
 */
export async function sendMail(options: { to: string; subject: string; text?: string; html?: string }) {
  const startedAt = Date.now();
  if (!transporter) {
    logger.warn(
      {
        to: options.to,
        subject: options.subject,
        missing: missingMailKeys(),
        hint: "set BREVO_SMTP_USER + BREVO_SMTP_KEY in backend/.env, then restart the server",
      },
      "email SKIPPED — SMTP not configured",
    );
    return false;
  }
  logger.info(
    { to: options.to, subject: options.subject, host: mailHost, port: mailPort, from: env.MAIL_FROM },
    "sending email",
  );
  try {
    const info = await transporter.sendMail({ from: env.MAIL_FROM, ...options });
    const rejected = info.rejected ?? [];
    if (rejected.length > 0) {
      logger.warn(
        { to: options.to, subject: options.subject, rejected, response: info.response },
        "email partially rejected by SMTP provider",
      );
    }
    logger.info(
      {
        to: options.to,
        subject: options.subject,
        messageId: info.messageId,
        accepted: info.accepted,
        rejected,
        response: info.response,
        durationMs: Date.now() - startedAt,
      },
      "email sent — provider accepted the message",
    );
    return true;
  } catch (err) {
    logger.error(
      { err, to: options.to, subject: options.subject, host: mailHost, port: mailPort, from: env.MAIL_FROM, durationMs: Date.now() - startedAt },
      "email SEND FAILED — check SMTP credentials, MAIL_FROM (must be a verified Brevo sender) and provider limits",
    );
    return false;
  }
}

export function sendVerificationEmail(user: { email: string; name: string }, token: string) {
  const link = buildLink("/verify-email", token);
  // Dev convenience: the link is printed so the flow can be completed even when
  // SMTP is not configured. Never logged in production (it is a live token).
  if (env.NODE_ENV !== "production") {
    logger.info({ to: user.email, verifyLink: link }, "verification link (dev only — also emailed when SMTP works)");
  }
  const html = render("verification", { ...brandData(), ...userData(user), link, expiry: `${env.EMAIL_VERIFICATION_TTL_HOURS} hours` });
  return sendMail({
    to: user.email,
    subject: `${env.BRAND_NAME} - ${env.EMAIL_SUBJECT_VERIFY}`,
    html,
    text: `Hi ${user.name},\n\nPlease verify your email address by opening this link (valid for ${env.EMAIL_VERIFICATION_TTL_HOURS} hours):\n${link}\n`,
  });
}

export function sendResetEmail(user: { email: string; name: string }, token: string) {
  const link = buildLink("/reset-password", token);
  if (env.NODE_ENV !== "production") {
    logger.info({ to: user.email, resetLink: link }, "password reset link (dev only — also emailed when SMTP works)");
  }
  const html = render("reset-password", { ...brandData(), ...userData(user), link, expiry: `${env.PASSWORD_RESET_TTL_HOURS} hour(s)` });
  return sendMail({
    to: user.email,
    subject: `${env.BRAND_NAME} - ${env.EMAIL_SUBJECT_PASSWORD_RESET}`,
    html,
    text: `Hi ${user.name},\n\nYou requested a password reset. Open this link to choose a new password (valid for ${env.PASSWORD_RESET_TTL_HOURS} hour(s)):\n${link}\n\nIf you didn't request this, you can ignore this email.\n`,
  });
}

// ── Ops error alerts ──────────────────────────────────────────────────────────

const errorAlertHtml = (body: string) => `
  <div style="margin:0;padding:32px 16px;background:${env.BRAND_BACKGROUND_COLOR};font-family:Arial,Helvetica,sans-serif;">
    <div style="max-width:640px;margin:0 auto;background:#ffffff;border:1px solid #e5e5e5;border-radius:12px;overflow:hidden;">
      <div style="background:${env.BRAND_SURFACE_COLOR};color:#ffffff;padding:22px 28px;font-size:20px;font-weight:700;">${escapeHtml(env.BRAND_NAME)}</div>
      <div style="padding:28px;"><p style="margin:0 0 12px;color:${env.BRAND_TEXT_COLOR};">An operational alert was raised by the ${escapeHtml(env.BRAND_NAME)} backend.</p>
      <pre style="white-space:pre-wrap;background:#171717;color:#fca5a5;padding:16px;border-radius:8px;font-size:13px;line-height:1.6;">${escapeHtml(body)}</pre></div>
    </div>
  </div>`;

/**
 * Operational alert for 5xx responses and process crashes.
 * Recipients come from ERROR_EMAIL_TO (comma-separated) — nothing is sent
 * when it's empty. Fire-and-forget by contract: it never rejects, so an SMTP
 * hiccup can never mask or delay the error being handled.
 */
export function sendErrorEmail({ subject, body }: { subject: string; body: string }) {
  const recipients = env.ERROR_EMAIL_TO.split(",")
    .map((recipient) => recipient.trim())
    .filter(Boolean);
  if (recipients.length === 0) {
    logger.debug("Error alert skipped — ERROR_EMAIL_TO is not configured");
    return Promise.resolve({ skipped: true });
  }
  return sendMail({
    to: recipients.join(", "),
    subject: `${env.BRAND_NAME} - [${env.NODE_ENV}] ${subject}`,
    html: errorAlertHtml(body),
  }).catch((err) => {
    logger.error({ err }, "Error-alert email send failed");
    return false;
  });
}
