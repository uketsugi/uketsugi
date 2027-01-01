import { describe, expect, test } from "vitest";
import {
  quotedFrom,
  sentencesOf,
  speakersOf,
  textOfQuote,
  withList,
} from "../src/digest/quotes.ts";

const LONG = "The queue retries a failed delivery five times, see src/queue/retry.ts. ".repeat(4);

/** What is kept of a quotation from one message, and of one from an agent's answer. */
function told(message: string, quotation: string): string | null {
  const quoted = quotedFrom(sentencesOf([message]), quotation);
  return quoted === null ? null : textOfQuote(quoted);
}
function given(answer: string, quotation: string): string | null {
  const all = sentencesOf([answer]);
  const quoted = quotedFrom(all, quotation);
  return quoted === null ? null : textOfQuote(withList(quoted, all));
}

describe("the words a model quotes from a session", () => {
  const requests = "Why is it slow?  Also,\nfrom now on always use UTC in job logs.";
  const rule = "Also, from now on always use UTC in job logs.";

  test("are kept as the whole sentence a request holds them in, and not where none does", () => {
    expect(told(requests, rule)).toBe(rule);
    expect(told(requests, "always use UTC")).toBe(rule);
    expect(told(requests, "always use local time in job logs")).toBeNull();
    expect(told(requests, "   ")).toBeNull();
    expect(told(requests, "…")).toBeNull();
  });

  test("may be cut with an ellipsis, where the record holds every piece in that order", () => {
    expect(told(requests, "Why is it slow? … always use UTC")).toBe(`Why is it slow? ${rule}`);
    expect(told(requests, "always use UTC ... Why is it slow?")).toBeNull();
    expect(told(requests, "always use UTC … in email")).toBeNull();
    expect(told("Take the **7:40** from `Leeds`.", "the 7:40 from Leeds")).toBe(
      "Take the 7:40 from Leeds.",
    );
    expect(told("It rains. It pours. It snows.", "It rains … It snows")).toBe(
      "It rains. … It snows.",
    );
  });

  test("never say the reverse of their sentence, whatever the model left out of it", () => {
    const refusal = "I do not\nwant the red one, I want the blue. Thanks! I never said yes.";
    const whole = "I do not want the red one, I want the blue.";
    expect(told(refusal, "I … want the red one")).toBe(whole);
    expect(told(refusal, "want the red one")).toBe(whole);
    expect(told(refusal, "I … said yes")).toBe(`${whole} … I never said yes.`);
  });

  test("of an agent go on from a line that only leads in to what it leads in to", () => {
    const answer = `For dinner, you could try:\n\n- **Mansaf**, with lamb\n- Fattoush\n\n${LONG}${LONG}`;
    expect(given(answer, "you could try:")).toMatch(
      /^For dinner, you could try: - Mansaf, with lamb - Fattoush The queue/,
    );
    expect(given(answer, "you could try:")?.length).toBeLessThan(540);
    expect(given("You could try:", "You could try:")).toBe("You could try:");
  });

  test("of an agent go on with the list they stop in, and not past its end", () => {
    const answer = "Try these:\n1. **Mansaf**: lamb. It is rich.\n2. Fattoush\n\nEnjoy your meal.";
    const list = "Mansaf: lamb. It is rich. 2. Fattoush";
    expect(given(answer, "Mansaf: lamb")).toBe(list);
    expect(told(answer, "Mansaf: lamb")).toBe("Mansaf: lamb.");
    expect(given(answer, "Fattoush")).toBe("Fattoush");
    expect(given(answer, "Enjoy your meal")).toBe("Enjoy your meal.");
  });

  test("are every sentence that one piece of the quotation runs over", () => {
    const record = "We moved in May. The lease is mine. It ends in June.";
    expect(told(record, "moved in May. The lease")).toBe("We moved in May. The lease is mine.");
  });

  test("go on from a question to its answer in the same message, and to no other", () => {
    const denied = "Is it true that I signed the lease? No, I never did. Goodbye.";
    const whole = "Is it true that I signed the lease? No, I never did.";
    expect(told(denied, "I signed the lease")).toBe(whole);
    expect(told("Signed the lease? Really? No. Bye.", "Signed the lease")).toBe(
      "Signed the lease? Really? No.",
    );
    const asked = sentencesOf(["Did I sign the lease?", "Thanks for that."]);
    expect(textOfQuote(quotedFrom(asked, "sign the lease") ?? [])).toBe("Did I sign the lease?");
  });
});

describe("who said the words a person quotes in a request", () => {
  /** The names of those whose words these are, where the model names this speaker or none; none for the person's own. */
  function by(message: string, words: string, named = ""): string[] {
    const all = sentencesOf([message]);
    return speakersOf(quotedFrom(all, words) ?? [], all, named);
  }
  const RULE = "always use UTC in job logs";
  const OWN = `from now on ${RULE}`;
  const TALK = "Rui: hi\nAna: hello\nRui: I quit. For good.\nAna: Why?";

  test.each([
    ["a log", `ERROR: disk full\nINFO: retrying\nERROR: disk full\n${OWN}`],
    ["a log with times", `10:31 ERROR: disk full\n10:32 INFO: ok\n10:33 ERROR: full\nNow ${OWN}`],
    ["a config", `config: debug\nconfig: prod\nregion: eu\n${OWN}`],
    ["YAML", `on:\n  push:\n    branches: [main]\njobs:\n  push: x\n${OWN}`],
    ["code", `try:\n    run()\nexcept:\n    pass\ntry:\n    stop()\nPlease, ${OWN}`],
    ["a talk", `${TALK}\nPlease, ${OWN}`],
    ["one message", `Marta: I quit.\n${OWN}`],
  ])("the person, for a rule under %s", (_, message) => {
    expect(by(message, RULE)).toEqual([]);
    expect(by(message.replace(OWN, `\n${OWN}`), RULE)).toEqual([]);
  });

  test.each([
    ["Note:", `Note: ${OWN}`],
    ["one heading of two", `Goal: speed\nAlso: ${OWN}`],
    ["one heading again and again", `Rule: be brief\nRule: ${OWN}`],
    ["a heading that comes twice beside another", `Goal: speed\nRule: be brief\nRule: ${OWN}`],
    ["a name in a talk of three lines", `Rui: hi\nAna: hello\nRui: ${OWN}`],
  ])("the person, for a rule after %s", (_, message) => {
    expect(by(message, RULE)).toEqual([]);
  });

  test("whoever a talk names at the start of the line, whether or not the model names them", () => {
    expect(by(TALK, "I quit")).toEqual(["Rui"]);
    expect(by(TALK, "For good", "Rui")).toEqual(["Rui"]);
    expect(by(TALK, "hello")).toEqual(["Ana"]);
    expect(by("Rui: hi\nAna: hello\nRui: I quit.", "hello", "ana")).toEqual(["Ana"]);
  });

  test("several, where the words run over two speakers", () => {
    expect(by(`${TALK}\nAna: Oh no.`, "I quit … Oh no")).toEqual(["Rui", "Ana"]);
  });

  test("the person, where the one name before the words is not the one the model gives", () => {
    expect(by("Marta: I quit.", "I quit")).toEqual([]);
    expect(by("Marta: I quit.", "I quit", "Bea")).toEqual([]);
  });

  test("the person, on a line that begins with no name, even one that only wraps", () => {
    expect(by(`${TALK}\nI quit too.`, "I quit too", "Rui")).toEqual([]);
    expect(by(`${TALK}\nI quit too.`, "For good … I quit too", "Rui")).toEqual([]);
    expect(by("Rui: hi\nAna: no\nRui: I do not\nwant it.", "want it", "Rui")).toEqual([]);
  });

  test.each([
    "Marta: I quit.",
    "Marta wrote: I quit.",
    "[10:32] Marta: I quit.",
    "**Marta** (10:32): I quit.",
    "> 30.12.2026, 10:32 - Marta: I quit.",
  ])("Marta, where the model names her and the line is %s", (line) => {
    expect(by(line, "I quit", "marta")).toEqual(["Marta"]);
  });

  test.each(["I love Marta: she quit.", "Marta quit.", "See https://marta.example"])(
    "the person, where the model names Marta and the line is %s",
    (line) => {
      expect(by(line, line, "Marta")).toEqual([]);
    },
  );
});
