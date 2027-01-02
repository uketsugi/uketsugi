/**
 * Phone numbers, found as people write them where they live. The library reads a number written
 * without its country code only as a number of the country it is told, so a run of digits is read
 * once for each country below. The countries are the sixteen with the most people online (the
 * United States counts for Canada as well), which between them hold the national ways of writing
 * of most of the world's users: a number from another country is found when it is written with its
 * `+`. Four more, whose numbers have eight digits, are read only beside a word that says telephone.
 */
import { type CountryCode, findPhoneNumbersInText } from "libphonenumber-js/max";
import type { Span } from "./hidden.ts";

const COUNTRIES = [
  ...["US", "IN", "CN", "ID", "BR", "RU", "MX", "JP"],
  ...["DE", "GB", "FR", "IT", "ES", "KR", "TR", "AU"],
] as const;
const EIGHT_DIGIT_COUNTRIES = ["DK", "NO", "SG", "HK"] as const;

/** A run of digits and separators, which is where a number is. A newline or a comma ends one. */
const RUN = /\+?\(?\d(?:[\d\u00a0 ()./-]*[\d)])?/g;
const WRITTEN = /^\+?[\d\u00a0 ()./-]+$/;

/** More digits than three numbers hold: a list or a table of figures, not a number among words. */
const LONGEST_NUMBER_RUN = 45;

/**
 * The digits of one text that are read in every country. Each costs a pass of the library, so a
 * text of thousands of runs, a pasted table, would hold the server up for seconds (the scan runs
 * on its event loop); what is past this is read as a United States number was before, once.
 */
const DIGITS_READ_EVERYWHERE = 3000;

/** The fewest digits of a number written beside a word that says telephone. */
const LABELLED_FLOOR = 8;

/**
 * A word that says a number is a telephone number, written before it on its line. Between it and
 * the number may stand a closed few words and nothing else: "nr", "no", "number", "nummer" and
 * then "is" or "er" ("phone number is 20123456", not "phone order 20123456"), or the way a number
 * is given to a person, a pronoun and "on", "at" or "på" ("call me on", "ring til mig på").
 */
const GIVEN_TO =
  "(?:\\W{1,3}til)?\\W{1,3}(?:me|us|you|him|her|them|mig|dig|os|ham|hende|dem|meg|deg|oss|henne)\\W{1,3}(?:on|at|p[åa]|paa)";
const SAYS_TELEPHONE = new RegExp(
  "(?:(?:tel|phone|mobile|mob|cell|fax|sms|call|ring|whatsapp|tlf|telefon|telefone|telefono|téléphone|tél)[\\p{L}.]*" +
    "(?:\\W{1,3}(?:nr|no|number|nummer)\\.?)?(?:\\W{1,3}(?:is|er))?" +
    `(?:${GIVEN_TO})?|text${GIVEN_TO})\\W{0,12}$`,
  "iu",
);

/** Runs of digits as long as a number that are something else: a date, a year and a serial, thousands, an SSN, an IP address. */
const FIGURES = [
  /^\d{1,2}[. /-]\d{1,2}[. /-]\d{4}$/,
  /^(?:19|20)\d\d[ .-]\d{6,}$/,
  /(?:^|[ .-])(?:19|20)\d\d(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])(?:[ .-]|$)/,
  /^\d{1,3}(?: \d{3}){3,}$/,
  /^\d{3}-\d{2}-\d{4}$/,
  /^\d{1,3}(?:\.\d{1,3}){3}$/,
];

/**
 * What the library finds that is not a number. A bare run of digits is an order id as often as a
 * number, so a match needs a separator, a bracket or a leading plus. Anywhere, a group of digits
 * is set off from the next by one separator (a bracket aside) and the last is more than a digit:
 * `100 - 20 - 30`, `51.5074 -0.1278` and an ISBN's `0-306-40615-2` are sums, coordinates and
 * books, and a date with its year first is no number. Without a `+` a number has `floor` digits
 * or more, is not cut from a longer run of letters, digits and dashes (the groups of a UUID),
 * and is none of the FIGURES.
 */
function isWrittenNumber(text: string, span: Span, floor: number): boolean {
  const written = text.slice(span.start, span.end);
  const bare = floor === LABELLED_FLOOR && /^\d{8,11}$/.test(written);
  if (!(bare || /^\+|[ .\-(/]/.test(written)) || !WRITTEN.test(written)) return false;
  if (/[ .\-/]{2}|\D\d$/.test(written.replace(/[()]/g, ""))) return false;
  if (/[\p{L}\d_]$|\d[:.,]$/u.test(text.slice(Math.max(0, span.start - 2), span.start)))
    return false;
  if (/^[\p{L}\d_]|^[:.,/]\d/u.test(text.slice(span.end, span.end + 2))) return false;
  if (/\b\d{4}-\d\d-\d\d\b/.test(written)) return false;
  if (written.startsWith("+")) return true;
  const joined = text[span.start - 1] === "-" || /^-\w/.test(text.slice(span.end, span.end + 2));
  return (
    written.replace(/\D/g, "").length >= floor &&
    !joined &&
    !FIGURES.some((one) => one.test(written))
  );
}

/**
 * Where the numbers in one run are. The library finds a number by looking at every candidate of
 * the text it is given, once for each country, so a run that one country reads whole is not read
 * by the rest, and a run that is a table is read as a United States number was before, once.
 */
function numbersIn(
  text: string,
  run: Span,
  countries: readonly CountryCode[],
  floor: number,
): Span[] {
  const found = new Map<string, Span>();
  for (const country of countries) {
    for (const one of findPhoneNumbersInText(text.slice(run.start, run.end), country)) {
      const span = { start: run.start + one.startsAt, end: run.start + one.endsAt };
      if (isWrittenNumber(text, span, floor)) found.set(`${span.start}:${span.end}`, span);
    }
    if (found.has(`${run.start}:${run.end}`)) break;
  }
  return [...found.values()];
}

export function findPhoneNumbers(text: string): Span[] {
  // The library rejects each candidate that is not a number by throwing, and a throw takes a
  // stack trace, which was half the cost of a text of short digit groups. Nothing here reads one.
  const traced = Error.stackTraceLimit;
  Error.stackTraceLimit = 0;
  try {
    const found: Span[] = [];
    let budget = DIGITS_READ_EVERYWHERE;
    for (const run of text.matchAll(RUN)) {
      const digits = run[0].replace(/\D/g, "").length;
      // Too few digits to be a number, or no group of two digits in it, as in a sum or a list of single digits.
      if (digits < 8 || !/\d\d/.test(run[0])) continue;
      const labelled = SAYS_TELEPHONE.test(text.slice(Math.max(0, run.index - 30), run.index));
      const everywhere = digits <= LONGEST_NUMBER_RUN && budget > 0;
      budget -= everywhere ? digits : 0;
      const countries = !everywhere
        ? (["US"] as const)
        : labelled
          ? [...COUNTRIES, ...EIGHT_DIGIT_COUNTRIES]
          : COUNTRIES;
      const span = { start: run.index, end: run.index + run[0].length };
      found.push(...numbersIn(text, span, countries, labelled ? LABELLED_FLOOR : 9));
    }
    return found;
  } finally {
    Error.stackTraceLimit = traced;
  }
}
