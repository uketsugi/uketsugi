/** Whether people sign in or show a token is asked in one function, of the words an edition gives. */
import { describe, expect, test } from "vitest";
import {
  harnessesSignIn,
  type DashboardWords,
  type SignInWords,
  type TokenWords,
} from "../src/index.ts";

const base = { add_person: "a", sign_in: ["s"] };
const token: TokenWords = {
  ...base,
  key_form: true,
  token_command: "c",
  token_row: "r",
  shell_intro: "i",
  shell_elsewhere: "e",
  token_change: "t",
};
const signs: SignInWords = { ...base, key_form: false, no_token: "none" };

describe("harnessesSignIn", () => {
  test("is true of the words of an edition whose harnesses sign in, and narrows them to say why there is no token", () => {
    const words: DashboardWords = signs;
    expect(harnessesSignIn(words)).toBe(true);
    if (harnessesSignIn(words)) expect(words.no_token).toBe("none");
  });

  test("is false of the words of an edition that gives a token", () => {
    expect(harnessesSignIn(token)).toBe(false);
  });
});
