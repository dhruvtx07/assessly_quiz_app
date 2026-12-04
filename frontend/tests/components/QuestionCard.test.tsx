import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import QuestionCard from "../../src/components/quiz/QuestionCard";
import type { Question } from "../../src/types";

const mcq: Question = {
  id: "q1",
  quizId: "quiz-1",
  type: "MCQ",
  text: "Pick one",
  options: [{ text: "Alpha" }, { text: "Beta" }, { text: "Gamma" }],
  points: 1,
  order: 0,
};

function renderCard(question: Question, answer: Parameters<typeof QuestionCard>[0]["answer"] = null) {
  return render(
    <QuestionCard
      question={question}
      index={0}
      total={1}
      onAnswer={vi.fn()}
      answer={answer}
    />,
  );
}

describe("QuestionCard", () => {
  it("restores a previously selected MCQ answer when the card is revisited", () => {
    renderCard(mcq, { selectedOption: 1 });

    const selected = screen.getByRole("button", { name: /Beta/ });
    const unselected = screen.getByRole("button", { name: /Gamma/ });

    expect(selected.className).toContain("border-primary/60");
    expect(unselected.className).not.toContain("border-primary/60");
  });

  it("restores a previously typed text answer", () => {
    renderCard(
      { ...mcq, type: "SHORT_ANSWER", text: "Explain", options: null },
      { textAnswer: "Because it is" },
    );

    expect(screen.getByPlaceholderText("Write your answer…")).toHaveValue("Because it is");
  });

  it("restores previously selected multi-select options", () => {
    renderCard(
      { ...mcq, type: "MULTI_SELECT", text: "Pick many" },
      { selectedOption: [0, 2] },
    );

    expect(screen.getByRole("button", { name: /Alpha/ }).className).toContain("border-primary/60");
    expect(screen.getByRole("button", { name: /Beta/ }).className).not.toContain("border-primary/60");
    expect(screen.getByRole("button", { name: /Gamma/ }).className).toContain("border-primary/60");
  });
});
