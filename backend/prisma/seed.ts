/**
 * Demo seed — mirrors the auth service's demo users so the flows are
 * testable end-to-end right after `npm run db:push` / migrations.
 *
 *   teacher@demo.com  / Demo1234!   (ACTIVE teacher)
 *   student@demo.com  / Demo1234!   (ACTIVE student)
 *   pending@demo.com  / Demo1234!   (PENDING — exercises the verification gate)
 */
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcrypt";
import { seedDefaultPlans } from "../src/services/plan.service.js";

const prisma = new PrismaClient();

const DEMO_PASSWORD = "Demo1234!";

async function upsertDemoUser(input: {
  email: string;
  name: string;
  role: "STUDENT" | "TEACHER";
  status: "ACTIVE" | "PENDING";
}) {
  const password = await bcrypt.hash(DEMO_PASSWORD, 12);
  const user = await prisma.user.upsert({
    where: { email: input.email },
    update: {},
    create: {
      email: input.email,
      name: input.name,
      password,
      role: input.role,
      emailVerified: input.status === "ACTIVE",
      status: input.status,
    },
  });
  console.log(`seeded ${input.email} (${input.role}, ${input.status})`);
  return user;
}

async function seedPreloadedQuizzes(teacherId: string) {
  const preloaded = [
    {
      title: "JavaScript & TypeScript Essentials",
      description: "Core concepts covering closures, async/await, types, and modern ES features.",
      category: "Programming",
      questions: [
        {
          type: "MCQ" as const,
          section: "Core JS",
          text: "Which method creates a new array populated with the results of calling a function on every element?",
          options: [
            { text: "Array.prototype.map()", isCorrect: true },
            { text: "Array.prototype.forEach()", isCorrect: false },
            { text: "Array.prototype.reduce()", isCorrect: false },
            { text: "Array.prototype.filter()", isCorrect: false },
          ],
          points: 1,
        },
        {
          type: "TRUE_FALSE" as const,
          section: "TypeScript",
          text: "TypeScript interfaces exist at runtime after compilation to JavaScript.",
          options: [
            { text: "True", isCorrect: false },
            { text: "False", isCorrect: true },
          ],
          points: 1,
        },
        {
          type: "MULTI_SELECT" as const,
          section: "Async",
          text: "Which of the following are valid Promise states in JavaScript?",
          options: [
            { text: "pending", isCorrect: true },
            { text: "fulfilled", isCorrect: true },
            { text: "rejected", isCorrect: true },
            { text: "paused", isCorrect: false },
          ],
          points: 2,
        },
      ],
    },
    {
      title: "General Science & Physics",
      description: "Test your knowledge of fundamental physics, chemistry, and biology.",
      category: "Science",
      questions: [
        {
          type: "FILL_BLANK" as const,
          section: "Chemistry",
          text: "The chemical symbol for Gold is ____.",
          correctAnswer: "Au",
          points: 1,
        },
        {
          type: "NUMERIC" as const,
          section: "Physics",
          text: "Approximately how many meters per second squared is Earth's standard gravitational acceleration (to 1 decimal place)?",
          correctAnswer: "9.8",
          points: 2,
        },
        {
          type: "MCQ" as const,
          section: "Biology",
          text: "Which organelle is known as the powerhouse of the cell?",
          options: [
            { text: "Mitochondria", isCorrect: true },
            { text: "Ribosome", isCorrect: false },
            { text: "Golgi apparatus", isCorrect: false },
            { text: "Nucleus", isCorrect: false },
          ],
          points: 1,
        },
      ],
    },
    {
      title: "World Geography & Capitals",
      description: "Explore continents, landmarks, and capital cities around the globe.",
      category: "Geography",
      questions: [
        {
          type: "SHORT_ANSWER" as const,
          section: "Capitals",
          text: "What is the capital city of Japan?",
          correctAnswer: "Tokyo",
          points: 1,
        },
        {
          type: "MCQ" as const,
          section: "Rivers",
          text: "Which river flows through Cairo?",
          options: [
            { text: "Nile", isCorrect: true },
            { text: "Amazon", isCorrect: false },
            { text: "Danube", isCorrect: false },
            { text: "Yangtze", isCorrect: false },
          ],
          points: 1,
        },
      ],
    },
  ];

  for (const q of preloaded) {
    const exists = await prisma.quiz.findFirst({
      where: { title: q.title, teacherId },
      select: { id: true },
    });
    if (exists) continue;
    await prisma.quiz.create({
      data: {
        title: q.title,
        description: q.description,
        category: q.category,
        isPublished: true,
        quizMode: "BOTH",
        teacherId,
        questions: {
          create: q.questions.map((item, idx) => ({
            type: item.type,
            section: item.section,
            text: item.text,
            options: "options" in item ? item.options : undefined,
            correctAnswer: "correctAnswer" in item ? item.correctAnswer : null,
            points: item.points,
            order: idx,
          })),
        },
      },
    });
    console.log(`seeded preloaded quiz: ${q.title}`);
  }
}

async function main() {
  // Plans + FREE-plan throttle settings must exist before users (auth-service
  // parity: signup provisions the default plan).
  await seedDefaultPlans();
  console.log("seeded default plans (FREE + throttle settings)");

  const teacher = await upsertDemoUser({ email: "teacher@demo.com", name: "Demo Teacher", role: "TEACHER", status: "ACTIVE" });
  await upsertDemoUser({ email: "student@demo.com", name: "Demo Student", role: "STUDENT", status: "ACTIVE" });
  await upsertDemoUser({ email: "pending@demo.com", name: "Pending User", role: "STUDENT", status: "PENDING" });

  await seedPreloadedQuizzes(teacher.id);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
