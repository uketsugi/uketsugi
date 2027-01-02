import { expect, test } from "vitest";
import {
  ALL_MY_WORK,
  createQuestions,
  isYes,
  wishQuestion,
  wishRequest,
} from "../src/wish-question.ts";

test("the question is at most three lines of 72, holds the whole claim, and says when the room is full", () => {
  const claim = "I want a short summary at the end of every answer, in plain bullet points";
  const text = wishQuestion(claim, false) ?? "";
  const lines = text.split("\n");
  expect(lines.length).toBeLessThanOrEqual(3);
  expect(lines.every((line) => line.length <= 72)).toBe(true);
  expect(lines.slice(1).join(" ")).toBe(claim);
  const full = wishQuestion("Short answers", true) ?? "";
  expect(full.split("\n")).toHaveLength(3);
  expect(full).toContain("no room");
});

test("a claim that cannot be read whole is not asked about", () => {
  expect(wishQuestion("word ".repeat(30).trim(), false)).toBeNull();
  expect(wishQuestion("x".repeat(80), false)).toBeNull();
  expect(wishQuestion("two\nlines", false)).toBeNull();
  // Where the room is full a line goes to saying so, so less of the claim fits.
  const claim = "I want a short summary at the end of every answer, in plain bullet points";
  expect(wishQuestion(claim, true)).toBeNull();
});

test("only the one exact answer is a yes", () => {
  expect(isYes({ action: "accept", content: { show: "everywhere" } })).toBe(true);
  expect(isYes({ action: "accept", content: { show: "no" } })).toBe(false);
  expect(isYes({ action: "accept", content: {} })).toBe(false);
  expect(isYes({ action: "accept" })).toBe(false);
  expect(isYes({ action: "decline", content: { show: "everywhere" } })).toBe(false);
  expect(isYes({ action: "accept", content: { show: "everywhere", extra: 1 } })).toBe(false);
});

test("an answer is taken for a question that was put, once, and a session is asked twice at most", () => {
  const questions = createQuestions();
  const at = new Date("2026-12-31T10:00:00Z");
  expect(questions.answer("p\nthis", at)).toBe(false);
  expect(questions.ask("s", "p\nthis", at)).toBe(true);
  expect(questions.answer("p\nother", at)).toBe(false);
  expect(questions.answer("p\nthis", at)).toBe(true);
  expect(questions.answer("p\nthis", at)).toBe(false);
  expect(questions.ask("s", "p\nsecond", at)).toBe(true);
  expect(questions.ask("s", "p\nthird", at)).toBe(false);
  expect(questions.ask("t", "p\nelsewhere", at)).toBe(true);
  // A question not answered within ten minutes is spent.
  expect(questions.answer("p\nsecond", new Date(at.getTime() + 11 * 60_000))).toBe(false);
});

test("the form opens on no and keeps its words, so that accepting it as it opened marks nothing", () => {
  const { inputRequests } = wishRequest("Tell every session of yours this?") as unknown as {
    inputRequests: { wish: { params: { requestedSchema: { properties: { show: object } } } } };
  };
  const show = inputRequests.wish.params.requestedSchema.properties.show as {
    enum: string[];
    enumNames: string[];
    default: string;
    title: string;
  };
  expect(show.title).toBe("Tell them");
  expect(show.enum).toEqual(["no", ALL_MY_WORK]);
  expect(show.enumNames).toEqual(["No, only when they search", "Yes, in all my work"]);
  expect(show.default).toBe("no");
  expect(isYes({ action: "accept", content: { show: show.default } })).toBe(false);
});
