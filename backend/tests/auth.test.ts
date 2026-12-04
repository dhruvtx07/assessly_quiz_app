import { describe, it, expect, vi, beforeEach } from "vitest";
import { prismaMock } from "./helpers/prismaMock.js";

vi.mock("../src/config/db.js", () => ({ default: prismaMock }));

// Must import AFTER vi.mock so the mock is in place
const { register, login, getMe, rotateSession, endSession } = await import("../src/services/auth.service.js");

/** Minimal Express response mock with cookie / clearCookie / status / json stubs */
function makeResMock() {
  return {
    cookie: vi.fn(),
    clearCookie: vi.fn(),
    status: vi.fn().mockReturnThis(),
    json: vi.fn(),
  };
}

describe("auth.service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("register", () => {
    it("creates a user and returns a JWT token", async () => {
      prismaMock.user.findUnique.mockResolvedValue(null);
      prismaMock.user.create.mockResolvedValue({
        id: "uuid-1",
        email: "teacher@test.com",
        name: "Test Teacher",
        role: "TEACHER",
      });
      // Plan provisioning + mail throttle read the default plan.
      prismaMock.plan.findFirst.mockResolvedValue({ id: "plan-1", code: "FREE", name: "Free" });
      prismaMock.userSubscription.create.mockResolvedValue({ id: "sub-1" });
      prismaMock.planThrottleSetting.findUnique.mockResolvedValue(null); // throttle disabled → passthrough

      const result = await register({
        email: "teacher@test.com",
        password: "password123",
        name: "Test Teacher",
        role: "TEACHER",
      });

      expect(result.user.email).toBe("teacher@test.com");
      expect(result.user.role).toBe("TEACHER");
      expect(typeof result.token).toBe("string");
    });

    it("throws 409 when email is already registered", async () => {
      prismaMock.user.findUnique.mockResolvedValue({ id: "existing" });

      await expect(
        register({ email: "dup@test.com", password: "pass", name: "X", role: "STUDENT" })
      ).rejects.toMatchObject({ statusCode: 409, message: "Email already registered" });
    });
  });

  describe("login", () => {
    it("returns user and token with correct credentials and sets cookies", async () => {
      const { default: bcrypt } = await import("bcrypt");
      const hashed = await bcrypt.hash("password123", 10);

      prismaMock.user.findUnique.mockResolvedValue({
        id: "uuid-1",
        email: "student@test.com",
        name: "Student",
        role: "STUDENT",
        password: hashed,
        emailVerified: true,
        status: "ACTIVE",
      });

      prismaMock.refreshToken.create.mockResolvedValue({ id: "rt-uuid-1" });

      const res = makeResMock();
      const result = await login({ email: "student@test.com", password: "password123" }, res as never);

      expect(result.user.email).toBe("student@test.com");
      expect(typeof result.token).toBe("string");
      // Cookies must have been set
      expect(res.cookie).toHaveBeenCalledWith("access_token", expect.any(String), expect.objectContaining({ httpOnly: true }));
      expect(res.cookie).toHaveBeenCalledWith("refresh_token", expect.any(String), expect.objectContaining({ httpOnly: true }));
    });

    it("throws 401 when user does not exist", async () => {
      prismaMock.user.findUnique.mockResolvedValue(null);
      const res = makeResMock();

      await expect(
        login({ email: "nobody@test.com", password: "pass" }, res as never)
      ).rejects.toMatchObject({ statusCode: 401 });
    });

    it("throws 401 when password is wrong", async () => {
      const { default: bcrypt } = await import("bcrypt");
      const hashed = await bcrypt.hash("correct", 10);

      prismaMock.user.findUnique.mockResolvedValue({
        id: "uuid-1",
        email: "user@test.com",
        password: hashed,
        emailVerified: true,
        status: "ACTIVE",
      });

      const res = makeResMock();
      await expect(
        login({ email: "user@test.com", password: "wrong" }, res as never)
      ).rejects.toMatchObject({ statusCode: 401 });
    });

    it("throws 403 EMAIL_NOT_VERIFIED when email not verified", async () => {
      const { default: bcrypt } = await import("bcrypt");
      const hashed = await bcrypt.hash("Password1!", 10);

      prismaMock.user.findUnique.mockResolvedValue({
        id: "uuid-2",
        email: "unverified@test.com",
        name: "U",
        role: "STUDENT",
        password: hashed,
        emailVerified: false,
        status: "PENDING",
      });

      const res = makeResMock();
      await expect(
        login({ email: "unverified@test.com", password: "Password1!" }, res as never)
      ).rejects.toMatchObject({ statusCode: 403, code: "EMAIL_NOT_VERIFIED" });
    });
  });

  describe("getMe", () => {
    it("returns user by id", async () => {
      prismaMock.user.findUnique.mockResolvedValue({
        id: "uuid-1",
        email: "u@test.com",
        name: "U",
        role: "STUDENT",
        createdAt: new Date(),
      });

      const user = await getMe("uuid-1");
      expect(user.id).toBe("uuid-1");
    });

    it("throws 404 when user not found", async () => {
      prismaMock.user.findUnique.mockResolvedValue(null);
      await expect(getMe("bad-id")).rejects.toMatchObject({ statusCode: 404 });
    });
  });

  describe("rotateSession", () => {
    it("returns false for an invalid refresh token", async () => {
      const res = makeResMock();
      const result = await rotateSession("not.a.valid.jwt", res as never);
      expect(result).toBe(false);
    });

    it("returns false and clears cookies on reuse attack (already-revoked token)", async () => {
      // Craft a valid-looking JWT with our test secret
      const { issueRefreshToken } = await import("../src/utils/jwt.js");
      const token = issueRefreshToken({ sub: "user-1", jti: "rt-1" });

      prismaMock.refreshToken.findFirst.mockResolvedValue({
        id: "rt-1",
        userId: "user-1",
        revokedAt: new Date(), // already revoked
        expiresAt: new Date(Date.now() + 100_000),
      });
      prismaMock.refreshToken.updateMany.mockResolvedValue({ count: 1 });

      const res = makeResMock();
      const result = await rotateSession(token, res as never);
      expect(result).toBe(false);
      expect(res.clearCookie).toHaveBeenCalled();
    });
  });

  describe("endSession", () => {
    it("clears cookies even if no token provided", async () => {
      const res = makeResMock();
      await endSession(undefined, res as never);
      expect(res.clearCookie).toHaveBeenCalledWith("access_token", expect.any(Object));
      expect(res.clearCookie).toHaveBeenCalledWith("refresh_token", expect.any(Object));
    });
  });
});

