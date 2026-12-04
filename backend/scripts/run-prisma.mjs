#!/usr/bin/env node
/**
 * Prisma CLI wrapper — composes DATABASE_URL from the DB_* settings in
 * backend/.env (single source of truth) and runs the local Prisma CLI.
 *
 *   node scripts/run-prisma.mjs db push
 *   node scripts/run-prisma.mjs migrate dev
 *   node scripts/run-prisma.mjs migrate deploy
 *   node scripts/run-prisma.mjs studio
 *   node scripts/run-prisma.mjs generate
 *   node scripts/run-prisma.mjs validate
 *
 * DATABASE_URL therefore does NOT need to exist in .env anymore. If the
 * operator exports DATABASE_URL in the shell it still wins (explicit override).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(currentDir, "..");
const envPath = path.join(backendRoot, ".env");

// Minimal .env loader (KEY=VALUE, quotes stripped, # comments ignored).
// Real environment variables win over .env values.
const dotEnv = {};
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) dotEnv[key] = value;
  }
}

const get = (key, fallback = "") => process.env[key] ?? dotEnv[key] ?? fallback;

const dialectRaw = get("DB_DIALECT", "mariadb").toLowerCase();
const provider = dialectRaw === "postgres" || dialectRaw === "postgresql" ? "postgresql" : "mysql";

const databaseUrl =
  process.env.DATABASE_URL ||
  `${provider}://${encodeURIComponent(get("DB_USER", "root"))}:${encodeURIComponent(get("DB_PASSWORD"))}@${
    get("DB_HOST", "localhost")
  }:${get("DB_PORT", "3306")}/${get("DB_NAME", "quiz_app")}`;

if (!databaseUrl || databaseUrl.endsWith(":/")) {
  console.error("run-prisma: could not compose DATABASE_URL — check the DB_* settings in backend/.env");
  process.exit(1);
}

const require = createRequire(import.meta.url);
let prismaCli;
try {
  prismaCli = require.resolve("prisma/build/index.js");
} catch {
  console.error("run-prisma: Prisma CLI not found — run npm install first");
  process.exit(1);
}

const args = process.argv.slice(2);
if (args.length === 0) {
  console.error("usage: node scripts/run-prisma.mjs <prisma args>");
  process.exit(1);
}

const result = spawnSync(process.execPath, [prismaCli, ...args], {
  stdio: "inherit",
  cwd: backendRoot,
  env: { ...process.env, DATABASE_URL: databaseUrl },
});

process.exit(result.status ?? 1);
