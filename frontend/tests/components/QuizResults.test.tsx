import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import QuizResults from "../../src/components/quiz/QuizResults";
import type { Answer, AnswerReveal, Attempt } from "../../src/types";

function makeAttempt(answers: Answer[], revealAnswers: AnswerReveal = "AFTER_SUBMIT"): Attempt {
  return {
    id: "attempt-1",
    quizId: "quiz-1",
    studentId: "student-1",
    score: 1,
    totalPoints: 2,
    percentage: 50,
    timeTaken: 30,
    completedAt: "2026-01-01T00:00:00.000Z",
    startedAt: "2026-01-01T00:00:00.000Z",
    quiz: { id: "quiz-1", title: "Science Quiz", revealAnswers },
    answers,
  };
}

const mcqAnswer: Answer = {
  id: "answer-1",
  questionId: "question-1",
  isAnswered: true,
  isCorrect: false,
  points: 0,
  selectedOption: 0,
  question: {
    id: "question-1",
    type: "MCQ",
    text: "Which planet is known as the Red Planet?",
    points: 1,
    options: [
      { text: "Venus", isCorrect: false },
      { text: "Mars", isCorrect: true },
      { text: "Jupiter", isCorrect: false },
    ],
  },
};

const textAnswer: Answer = {
  id: "answer-2",
  questionId: "question-2",
  isAnswered: true,
  isCorrect: true,
  points: 1,
  textAnswer: "H2O",
  question: {
    id: "question-2",
    type: "FILL_BLANK",
    text: "What is the chemical formula for water?",
    points: 1,
    correctAnswer: "H2O",
  },
};

function renderResults(attempt: Attempt) {
  return render(
    <MemoryRouter>
      <QuizResults attempt={attempt} showActions={false} />
    </MemoryRouter>,
  );
}

describe("QuizResults", () => {
  it("shows the student's selected choice and the correct choice", () => {
    renderResults(makeAttempt([mcqAnswer]));

    expect(screen.getByText("Which planet is known as the Red Planet?")).toBeInTheDocument();
    expect(screen.getByText("Your answer")).toBeInTheDocument();
    expect(screen.getByText("Correct answer")).toBeInTheDocument();
    // "Mars" is the correct option and is not the one the student picked.
    expect(screen.getByText("Mars")).toBeInTheDocument();
    expect(screen.getByText("Venus")).toBeInTheDocument();
  });

  it("shows the student's text answer next to the correct answer", () => {
    renderResults(makeAttempt([textAnswer]));

    expect(screen.getByText("What is the chemical formula for water?")).toBeInTheDocument();
    expect(screen.getAllByText("H2O")).toHaveLength(2);
  });

  it("hides the answer key for quizzes that never reveal answers", () => {
    const attempt = makeAttempt([], "NEVER");
    // The API omits the entire answers collection for NEVER quizzes.
    delete attempt.answers;
    renderResults(attempt);

    expect(screen.getByText(/answer details are hidden/i)).toBeInTheDocument();
    expect(screen.queryByText("Mars")).not.toBeInTheDocument();
  });
});
