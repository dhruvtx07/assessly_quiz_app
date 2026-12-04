import env from "../config/env.js";
import logger from "../utils/logger.js";
import prisma from "../config/db.js";
import { sendErrorEmail } from "../services/mail.service.js";

/**
 * Last-resort handler for errors that never reach the Express errorHandler
 * (async callbacks, timers, top-level module code). Request-cycle errors are
 * already logged and alerted there — this is the net for the rest.
 */
const logCrash = (error: unknown, code: string): void => {
  const err = error instanceof Error ? error : new Error(String(error ?? "unknown crash"));
  logger.error({ code, message: err.message, stack: err.stack }, `Process crash: ${code}`);

  // "Server down" alert — uncaughtException exits the process right after,
  // so this email is the only out-of-band trace an on-call gets.
  void sendErrorEmail({
    subject: `Server crash - ${code}`,
    body: [
      `Status:  ${code} (process-level crash)`,
      `Time:    ${new Date().toISOString()}`,
      `Env:     ${env.NODE_ENV}`,
      "",
      `Message: ${err.message}`,
      "",
      "Stack:",
      (err.stack ?? "n/a").split("\n").slice(0, 12).join("\n"),
    ].join("\n"),
  });

  // Fire-and-forget DB persistence.
  prisma.errorLog
    .create({ data: { status: 500, code, message: err.message, stack: err.stack ?? null } })
    .catch((logErr) => logger.warn({ err: logErr }, "error_logs write failed"));
};

/**
 * Installs process-level handlers. Call once at startup, before anything else.
 * - unhandledRejection  → log + alert, keep the process alive (Node ≥15 default crash)
 * - uncaughtException   → log + alert, then exit(1): the process state is unreliable
 */
export function installCrashHandlers(): void {
  process.on("unhandledRejection", (reason) => logCrash(reason, "UNHANDLED_REJECTION"));
  process.on("uncaughtException", (error) => {
    logCrash(error, "UNCAUGHT_EXCEPTION");
    // Grace period so the crash alert email can leave the door before exit.
    setTimeout(() => process.exit(1), 2000);
  });
}
