import { describe, it, expect, vi, beforeEach } from "vitest";
import { prismaMock } from "./helpers/prismaMock.js";

vi.mock("../src/config/db.js", () => ({ default: prismaMock }));

const { sendMailMock } = vi.hoisted(() => ({
  sendMailMock: vi.fn().mockResolvedValue(true),
}));
vi.mock("../src/services/mail.service.js", () => ({ sendMail: sendMailMock }));

const { sendQuizInvites, listQuizInvites } = await import("../src/services/quiz.service.js");
const { resolveShareToken } = await import("../src/services/share.service.js");

const TEACHER_ID = "teacher-uuid";
const QUIZ_ID = "quiz-uuid";

const baseQuiz = {
  id: QUIZ_ID,
  title: "Math Quiz",
  teacherId: TEACHER_ID,
  isPublished: true,
};

describe("quiz invites", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sendMailMock.mockResolvedValue(true);
  });

  it("creates a fresh invite per send instead of overwriting the previous one", async () => {
    prismaMock.quiz.findUnique.mockResolvedValue(baseQuiz);
    let seq = 0;
    prismaMock.quizInvite.create.mockImplementation(({ data }: { data: Record<string, unknown> }) =>
      Promise.resolve({
        id: `invite-${++seq}`,
        sentAt: new Date(),
        openedAt: null,
        attemptedAt: null,
        ...data,
      }),
    );

    await sendQuizInvites(QUIZ_ID, TEACHER_ID, ["Student@Example.com"], null);
    await sendQuizInvites(QUIZ_ID, TEACHER_ID, ["student@example.com"], null);

    expect(prismaMock.quizInvite.create).toHaveBeenCalledTimes(2);
    expect(prismaMock.quizInvite.upsert).not.toHaveBeenCalled();

    const first = prismaMock.quizInvite.create.mock.calls[0][0].data;
    const second = prismaMock.quizInvite.create.mock.calls[1][0].data;
    expect(first.email).toBe("student@example.com");
    expect(second.email).toBe("student@example.com");
    expect(first.token).not.toBe(second.token);
  });

  it("emails the invite token in the public share URL, not the raw quiz id", async () => {
    prismaMock.quiz.findUnique.mockResolvedValue(baseQuiz);
    prismaMock.quizInvite.create.mockImplementation(({ data }: { data: Record<string, unknown> }) =>
      Promise.resolve({
        id: "invite-1",
        sentAt: new Date(),
        openedAt: null,
        attemptedAt: null,
        ...data,
      }),
    );

    await sendQuizInvites(QUIZ_ID, TEACHER_ID, ["student@example.com"], null);

    const token = prismaMock.quizInvite.create.mock.calls[0][0].data.token as string;
    const mail = sendMailMock.mock.calls[0][0];
    expect(mail.text).toContain(`/share/${token}`);
    expect(mail.text).not.toContain(`/share/${QUIZ_ID}`);
  });

  it("resolves an invite token and records the first open", async () => {
    prismaMock.quizInvite.findUnique.mockResolvedValue({
      id: "invite-1",
      quizId: QUIZ_ID,
      expiresAt: null,
      openedAt: null,
    });
    prismaMock.quiz.findUnique.mockResolvedValue({
      ...baseQuiz,
      description: null,
      category: null,
      timerType: "NONE",
      timerSeconds: null,
      revealAnswers: "AFTER_SUBMIT",
      updatedAt: new Date(),
      teacher: { name: "Teacher" },
      _count: { questions: 1 },
    });

    const payload = await resolveShareToken("invite-token");

    expect(payload.kind).toBe("quiz");
    expect(prismaMock.quizInvite.updateMany).toHaveBeenCalledWith({
      where: { id: "invite-1", openedAt: null },
      data: { openedAt: expect.any(Date) },
    });
  });

  it("rejects an expired invite without recording an open", async () => {
    prismaMock.quizInvite.findUnique.mockResolvedValue({
      id: "invite-1",
      quizId: QUIZ_ID,
      expiresAt: new Date(Date.now() - 60_000),
      openedAt: null,
    });

    await expect(resolveShareToken("expired-token")).rejects.toMatchObject({ statusCode: 410 });
    expect(prismaMock.quizInvite.updateMany).not.toHaveBeenCalled();
  });

  it("attributes an attempt to the invite that preceded it, leaving a re-send pending", async () => {
    const older = new Date("2026-01-01T00:00:00Z");
    const newer = new Date("2026-02-01T00:00:00Z");
    const attemptAt = new Date("2026-01-15T00:00:00Z");

    prismaMock.quiz.findUnique.mockResolvedValue(baseQuiz);
    prismaMock.quizInvite.findMany.mockResolvedValue([
      {
        id: "newer",
        email: "student@example.com",
        sentAt: newer,
        expiresAt: null,
        openedAt: null,
      },
      {
        id: "older",
        email: "student@example.com",
        sentAt: older,
        expiresAt: null,
        openedAt: new Date("2026-01-02T00:00:00Z"),
      },
    ]);
    prismaMock.attempt.findMany.mockResolvedValue([
      {
        student: { email: "student@example.com" },
        completedAt: attemptAt,
        score: 8,
        totalPoints: 10,
        percentage: 80,
      },
    ]);

    const result = await listQuizInvites(QUIZ_ID, TEACHER_ID);

    const byId = new Map(result.map((invite) => [invite.id, invite]));
    expect(byId.get("older")).toMatchObject({ attempted: true, openedAt: expect.any(Date) });
    expect(byId.get("newer")).toMatchObject({ attempted: false, openedAt: null });
  });
});
