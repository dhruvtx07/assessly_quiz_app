// Mock for @prisma/client — reused across all test files.
// Import via: import prisma from '../src/config/db.js' after vi.mock('../src/config/db.js')

import { vi } from "vitest";

export const prismaMock = {
  user: {
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn().mockResolvedValue({}),
  },
  quiz: {
    findUnique: vi.fn(),
    findMany: vi.fn(),
    count: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
  quizInvite: {
    create: vi.fn(),
    findMany: vi.fn(),
    findUnique: vi.fn(),
    updateMany: vi.fn(),
    upsert: vi.fn(),
  },
  question: {
    findMany: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    aggregate: vi.fn(),
    count: vi.fn(),
    updateMany: vi.fn(),
  },
  attempt: {
    findUnique: vi.fn(),
    findMany: vi.fn(),
    count: vi.fn().mockResolvedValue(0),
    create: vi.fn(),
    update: vi.fn(),
  },
  liveSession: {
    count: vi.fn().mockResolvedValue(0),
  },
  answer: {
    createMany: vi.fn(),
  },
  emailToken: {
    create: vi.fn(),
    findUnique: vi.fn(),
    update: vi.fn(),
  },
  refreshToken: {
    create: vi.fn(),
    findFirst: vi.fn(),
    findUnique: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
    delete: vi.fn(),
    deleteMany: vi.fn(),
  },
  oAuthAccount: {
    findUnique: vi.fn(),
    create: vi.fn(),
  },
  errorLog: {
    create: vi.fn(),
  },
  plan: {
    findFirst: vi.fn(),
    findUnique: vi.fn(),
    findMany: vi.fn(),
  },
  planLimit: {
    findMany: vi.fn(),
    upsert: vi.fn(),
  },
  planThrottleSetting: {
    findUnique: vi.fn(),
    upsert: vi.fn(),
  },
  userSubscription: {
    create: vi.fn(),
    findFirst: vi.fn(),
    updateMany: vi.fn(),
  },
  throttleState: {
    upsert: vi.fn(),
    update: vi.fn(),
  },
  usageCounter: {
    upsert: vi.fn(),
    findMany: vi.fn(),
    update: vi.fn(),
  },
  usageLog: {
    create: vi.fn(),
    findUnique: vi.fn(),
  },
  usageWindow: {
    upsert: vi.fn(),
  },
  paymentOrder: {
    create: vi.fn(),
    findUnique: vi.fn(),
    findMany: vi.fn(),
    update: vi.fn(),
  },
  paymentEvent: {
    create: vi.fn(),
    findUnique: vi.fn(),
  },
  $transaction: vi.fn((arg: unknown) => {
    // Supports both interactive transactions (callback) and the array form
    // used by list/analytics services.
    if (typeof arg === "function") return (arg as (client: typeof prismaMock) => unknown)(prismaMock);
    if (Array.isArray(arg)) return Promise.all(arg);
    return Promise.resolve(arg);
  }),
};

export default prismaMock;
