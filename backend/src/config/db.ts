import { PrismaClient } from "@prisma/client";
import env from "./env.js";

// DB_LOG_QUERIES=true echoes every SQL statement (root-repo parity with
// Sequelize's DB_LOG_QUERIES). error/warn always logged.
const prisma = new PrismaClient({
  log: env.DB_LOG_QUERIES ? ["query", "error", "warn"] : ["error", "warn"],
});

export default prisma;
