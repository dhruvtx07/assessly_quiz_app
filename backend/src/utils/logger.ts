import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import pino from "pino";
import env from "../config/env.js";

/**
 * Logging transport — auth-service parity:
 *  - stdout always (container/Vercel-friendly)
 *  - when LOGS_DIR is set: app.log (everything) + error.log (error and above)
 *    under that directory. Relative paths anchor to the backend/ service root
 *    (never to process.cwd()), so they resolve identically no matter where
 *    node/npm is started from (terminal, pm2, scripts…). Absolute paths pass
 *    through untouched. Skipped in the test env so vitest runs stay clean.
 */
const currentDir = path.dirname(fileURLToPath(import.meta.url));
const serviceRoot = path.resolve(currentDir, "..", ".."); // src/utils → backend/ (also dist/utils → backend/)

const streams: pino.StreamEntry[] = [{ level: env.LOG_LEVEL as pino.Level, stream: process.stdout }];

if (env.NODE_ENV !== "test" && env.LOGS_DIR) {
  try {
    const logsDir = path.isAbsolute(env.LOGS_DIR) ? env.LOGS_DIR : path.resolve(serviceRoot, env.LOGS_DIR);
    fs.mkdirSync(logsDir, { recursive: true });
    streams.push(
      { level: env.LOG_LEVEL as pino.Level, stream: fs.createWriteStream(path.join(logsDir, "app.log"), { flags: "a" }) },
      { level: "error", stream: fs.createWriteStream(path.join(logsDir, "error.log"), { flags: "a" }) },
    );
  } catch {
    // A read-only filesystem must never stop the process from starting —
    // stdout logging keeps working.
  }
}

const logger = pino(
  {
    level: env.LOG_LEVEL,
    base: { service: "quiz-platform-backend" },
    timestamp: pino.stdTimeFunctions.isoTime,
  },
  pino.multistream(streams),
);

export default logger;
