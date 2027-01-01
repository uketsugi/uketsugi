import cardValidator from "card-validator";
import { describe, expect, test } from "vitest";
import data from "../src/scan/token-rules.json" with { type: "json" };
import { RULES } from "../src/scan/rules.ts";
import { scanText } from "../src/scan/scanner.ts";
import { re2 } from "../src/scan/token-rules.ts";

/**
 * No text a session can send holds the server up. The longest text scanned is the end-of-turn
 * hook's message, read to 64,000 characters (`READ_CHARS` of the session note); a field is at most
 * 20,000. Work is counted where it can be: the card validator's calls do not depend on the clock.
 * The rest is CPU time, which other work on the machine stretches little, against a bound of 3 s:
 * the slowest text below takes 0.1 to 0.9 s alone (a margin of three-fold or more), and
 * the texts that fail on the old code took 2.9 to 19 s. The scan runs on the event loop, so a text
 * of thousands of short runs of digits, where the phone rule reads each in every country, would
 * stall everyone else on the server: the rule reads only the first 3,000 digits in every country,
 * and those texts take 0.1 to 0.8 s, as they did (0.1 to 0.4 s) before the countries.
 */
const LONGEST = 64_000;
const BOUND_MS = 3000;

function cpuMs(work: () => void): number {
  const before = process.cpuUsage();
  work();
  const spent = process.cpuUsage(before);
  return (spent.user + spent.system) / 1000;
}

const repeated = (unit: string): string =>
  unit.repeat(Math.ceil(LONGEST / unit.length)).slice(0, LONGEST);

/** A text of digit groups of `size`, drawn from `alphabet` by a seeded generator, so that a run can be repeated. */
function random(alphabet: string, size: number, separators: string, seed = 1): string {
  let state = seed;
  const next = (below: number): number => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return state % below;
  };
  let text = "";
  while (text.length < LONGEST) {
    for (let at = 0; at < size; at += 1) text += alphabet[next(alphabet.length)];
    text += separators[next(separators.length)];
  }
  return text.slice(0, LONGEST);
}

/** Every keyword a vendored rule waits for, each followed by a run that no rule matches. */
function keywordText(): string {
  const keywords = [...new Set(data.rules.flatMap((rule) => rule.keywords))];
  let text = "";
  for (let at = 0; text.length < LONGEST; at += 1) {
    text += `${keywords[at % keywords.length]}_${"a".repeat(30)}.`;
  }
  return text.slice(0, LONGEST);
}

/** The vendored keywords in a seeded order, each with a random run after it. */
function shuffledKeywordText(): string {
  const keywords = [...new Set(data.rules.flatMap((rule) => rule.keywords))];
  const noise = random("abcdefghijklmnopqrstuvwxyz0123456789", 40, "=: \n", 3);
  let text = "";
  for (let at = 0; text.length < LONGEST; at += 1) {
    const keyword = keywords[(at * 7919) % keywords.length];
    text += `${keyword}${noise.slice(at * 41, at * 41 + 41)}`;
  }
  return text.slice(0, LONGEST);
}

describe("the scan of a long text", () => {
  const digits = "0123456789";
  test.each([
    ["digits joined by dashes", repeated("1-")],
    ["digits joined by spaces", repeated("4 ")],
    ["digits joined by dots", repeated("1.")],
    ["dates", repeated("2026-12-26 ")],
    ["telephone numbers", repeated("(415) 555-2671 ")],
    [
      "dates, figures and thousands between commas",
      repeated("2026-12-31, 12 34 56 78, 1 234 567 890, "),
    ],
    ["every keyword of the vendored rules", keywordText()],
    ["random single digits joined by dashes", random(digits, 1, "-")],
    ["random single digits joined by dashes or spaces", random(digits, 1, "- ")],
    ["random digits that begin networks, singly", random("3456", 1, "-")],
    ["random groups of two digits", random(digits, 2, "- ")],
    ["random groups of four digits", random(digits, 4, " ")],
    ["random groups of five digits", random(digits, 5, "-.")],
    ["random digits joined by dots", random(digits, 1, ".")],
    ["random numbers in brackets", random(digits + "()+-. ", 3, " ")],
    ["the keywords in another order, with random runs", shuffledKeywordText()],
  ])("is quick for %s", (_name, text) => {
    expect(cpuMs(() => scanText(text))).toBeLessThan(BOUND_MS);
  });

  // The phone rule reads each run of digits in every country, which on the event loop would hold
  // everybody else up: these took 1.4 to 2.1 s when it read all of them, and take 0.5 to 0.8 s.
  test.each([
    ["telephone numbers of another country, a line each", repeated("07400 123456\n")],
    ["groups of digits a line each, in the way of no country", repeated("4821 4821 4821\n")],
    ["telephone numbers of eight digits, labelled", repeated("tel 1234 5678\n")],
  ])("a phone number is looked for in %s in well under the bound", (_name, text) => {
    expect(cpuMs(() => scanText(text))).toBeLessThan(1200);
  });

  test("asks the card validator a number of times that does not grow with a random text", () => {
    const calls: unknown[] = [];
    const real = cardValidator.number;
    cardValidator.number = ((value: string, options?: object) => {
      calls.push(value);
      return real(value, options);
    }) as typeof cardValidator.number;
    try {
      for (const seed of [1, 2, 3]) {
        for (const text of [random(digits, 1, "-", seed), random("3456", 1, " ", seed)]) {
          RULES.find((rule) => rule.id === "credit-card")?.find(text);
        }
      }
    } finally {
      cardValidator.number = real;
    }
    // About 30,000 digit groups in each of six texts: a call for each would be 180,000.
    expect(calls.length).toBeLessThan(1000);
  });
});

describe("the card rule", () => {
  /** What the rule was before it counted for itself: every run of digit groups put to the validator. */
  function validatorSays(text: string): { start: number; end: number }[] {
    const groups = [...text.matchAll(/\d+/g)].map((m) => ({
      at: m.index,
      end: m.index + m[0].length,
      digits: m[0],
    }));
    const found: { start: number; end: number }[] = [];
    for (let first = 0; first < groups.length; first += 1) {
      let digits = "";
      for (let last = first; last < groups.length; last += 1) {
        const group = groups[last];
        const before = groups[last - 1];
        if (group === undefined) break;
        if (last > first && before !== undefined) {
          const gap = text.slice(before.end, group.at);
          if (gap !== " " && gap !== "-") break;
        }
        digits += group.digits;
        if (digits.length > 19) break;
        if (digits.length >= 13 && cardValidator.number(digits).isValid) {
          found.push({ start: groups[first]?.at ?? 0, end: group.end });
        }
      }
    }
    return found;
  }

  test("finds the numbers the validator accepts, in every grouping, as before", () => {
    let seed = 7;
    const random = (below: number): number => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed % below;
    };
    const digitsOf = (n: number): string => Array.from({ length: n }, () => random(10)).join("");
    const luhn = (body: string): string => {
      let sum = 0;
      for (let at = 0; at < body.length; at += 1) {
        let digit = Number(body[body.length - 1 - at]);
        if (at % 2 === 0) digit = digit * 2 > 9 ? digit * 2 - 9 : digit * 2;
        sum += digit;
      }
      return body + String((10 - (sum % 10)) % 10);
    };
    const prefixes = [
      "4",
      "51",
      "55",
      "2221",
      "34",
      "37",
      "6011",
      "65",
      "36",
      "300",
      "3528",
      "62",
      "622126",
      "81",
      "50",
      "56",
      "6759",
      "2200",
      "9",
      "1",
    ];
    const separators = [" ", "-", "  ", ".", ""];
    let accepted = 0;
    for (let round = 0; round < 3000; round += 1) {
      const prefix = prefixes[random(prefixes.length)] ?? "4";
      const body = prefix + digitsOf(Math.max(0, 11 + random(8) - prefix.length));
      const number = random(10) < 7 ? luhn(body) : body + digitsOf(1);
      const separator = separators[random(separators.length)] ?? " ";
      const groups: string[] = [];
      for (let at = 0; at < number.length; at += 1 + random(6))
        groups.push(number.slice(at, at + 1 + random(6)));
      const text = `ref ${groups.join(separator)} then ${digitsOf(random(25))} and 2 ${groups.join(" ")}`;
      const expected = validatorSays(text);
      accepted += expected.length;
      expect(RULES.find((rule) => rule.id === "credit-card")?.find(text)).toEqual(expected);
    }
    expect(accepted).toBeGreaterThan(500);
  });
});

describe("what the cheap checks leave to the libraries", () => {
  const luhnDigit = (body: string): number => {
    let sum = 0;
    for (let at = 0; at < body.length; at += 1) {
      let digit = Number(body[body.length - 1 - at]);
      if (at % 2 === 0) digit = digit * 2 > 9 ? digit * 2 - 9 : digit * 2;
      sum += digit;
    }
    return (10 - (sum % 10)) % 10;
  };

  test("the card rule agrees with the validator at and around every pattern the library holds, at every length, with a right and a wrong check digit", () => {
    const { creditCardType } = cardValidator;
    const rule = RULES.find((found) => found.id === "credit-card");
    let accepted = 0;
    for (const name of Object.values(creditCardType.types)) {
      for (const pattern of creditCardType.getTypeInfo(name).patterns) {
        const [low = 0, high = low] = [pattern].flat();
        for (const base of [low - 1, low, low + 1, high - 1, high, high + 1, (low + high) >> 1]) {
          const prefix = String(Math.max(0, base));
          for (const length of [13, 14, 15, 16, 17, 18, 19]) {
            if (length <= prefix.length) continue;
            for (const fill of ["0", "1", "9"]) {
              const body = prefix + fill.repeat(length - 1 - prefix.length);
              for (const check of [luhnDigit(body), (luhnDigit(body) + 3) % 10]) {
                const digits = body + String(check);
                const valid = cardValidator.number(digits).isValid;
                accepted += Number(valid);
                expect(rule?.find(digits), digits).toEqual(
                  valid ? [{ start: 0, end: length }] : [],
                );
              }
            }
          }
        }
      }
    }
    expect(accepted).toBeGreaterThan(1000);
  });

  test("a vendored rule is skipped only where it would find nothing, at the start, middle and end of a text", () => {
    const grains = "abcdefghijklmnopqrstuvwxyz0123456789";
    let found = 0;
    for (const rule of data.rules) {
      const pattern = re2(rule.regex);
      for (const keyword of rule.keywords.length > 0 ? rule.keywords : ["key"]) {
        for (const length of [8, 16, 20, 32, 40, 64]) {
          const secret = Array.from(
            { length },
            (_, at) => grains[(at * 7 + length) % grains.length],
          ).join("");
          for (const sample of [
            `${keyword}=${secret}`,
            `${keyword}: "${secret}"`,
            `${keyword}_${secret}`,
            secret,
          ]) {
            for (const around of [
              sample,
              `before ${sample}`,
              `${sample} after`,
              `top\n${sample}\nbottom`,
              `a ${sample}b ${sample}`,
            ]) {
              const matches = pattern.matcher(around).find();
              found += Number(matches);
              expect(pattern.test(around)).toBe(matches);
            }
          }
        }
      }
    }
    expect(found).toBeGreaterThan(100);
  });

  test("the card rule agrees with the validator on random numbers, whatever their leading digits and length", () => {
    const rule = RULES.find((found) => found.id === "credit-card");
    let state = 11;
    const next = (below: number): number => {
      state = (state * 1103515245 + 12345) & 0x7fffffff;
      return state % below;
    };
    let accepted = 0;
    for (let round = 0; round < 30_000; round += 1) {
      const length = 13 + next(7);
      let body = "";
      for (let at = 0; at < length - 1; at += 1) body += next(10);
      // Numbers from every leading digit, and the leading digits the library's patterns hold.
      if (round % 3 === 0) body = ["4", "5", "6", "3", "2", "8"][next(6)] + body.slice(1);
      const digits = body + String(next(2) === 0 ? luhnDigit(body) : next(10));
      const valid = cardValidator.number(digits).isValid;
      accepted += Number(valid);
      expect(rule?.find(digits), digits).toEqual(valid ? [{ start: 0, end: length }] : []);
    }
    expect(accepted).toBeGreaterThan(1000);
  });
});
