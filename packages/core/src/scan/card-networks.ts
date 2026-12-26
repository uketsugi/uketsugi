/**
 * What the card rule asks of card-validator, asked as seldom as its answers allow. A call costs
 * microseconds and a text of short digit groups holds thousands of runs, so no answer may depend
 * on the text repeating itself. The library's answer for 13 to 19 digits depends on the network,
 * which its patterns tell by the first `LEADING_DIGITS` digits, on the length, and on whether the
 * Luhn check passes. So the leading digits are sorted into the stretches of numbers that its
 * patterns cut them into (a table built once, each stretch put to the library once), and the
 * library judges once for each network, length and Luhn result.
 */
import cardValidator from "card-validator";

type Pattern = number | [number, number];

/** What the library makes of leading digits: no network holds them (nor any run that begins so), one does, or several. */
export type Leading =
  { readonly kind: "none" | "several" } | { readonly kind: "one"; readonly type: string };

const { creditCardType } = cardValidator;

const PATTERNS: readonly Pattern[] = Object.values(creditCardType.types).flatMap(
  (name) => creditCardType.getTypeInfo(name).patterns as Pattern[],
);

/** How many leading digits tell a network: the most that any of the library's patterns holds. */
export const LEADING_DIGITS = Math.max(
  ...PATTERNS.flatMap((pattern) => [pattern].flat().map((end) => String(end).length)),
);

const SPAN = 10 ** LEADING_DIGITS;

/** The leading digits as a number, and the library's answer for them. */
function askLibrary(leading: number): Leading {
  const { card, isPotentiallyValid } = cardValidator.number(
    String(leading).padStart(LEADING_DIGITS, "0"),
  );
  if (card !== null) return { kind: "one", type: card.type };
  return { kind: isPotentiallyValid ? "several" : "none" };
}

interface Table {
  /** The first leading number of each stretch, ascending: a stretch ends where the next begins. */
  readonly starts: readonly number[];
  readonly answers: readonly Leading[];
}

let built: Table | undefined;

/** Every pattern is a run of leading numbers; the answer can change only where one begins or ends. */
function table(): Table {
  if (built === undefined) {
    const edges = new Set([0]);
    for (const pattern of PATTERNS) {
      const [low = 0, high = low] = [pattern].flat();
      const scale = 10 ** (LEADING_DIGITS - String(low).length);
      edges.add(low * scale);
      if ((high + 1) * scale < SPAN) edges.add((high + 1) * scale);
    }
    const starts = [...edges].sort((a, b) => a - b);
    built = { starts, answers: starts.map(askLibrary) };
  }
  return built;
}

/** What the library makes of the first `LEADING_DIGITS` digits of a run. */
export function leadingOf(digits: string): Leading {
  const { starts, answers } = table();
  const leading = Number(digits.slice(0, LEADING_DIGITS));
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if ((starts[middle] ?? 0) <= leading) low = middle;
    else high = middle - 1;
  }
  return answers[low] ?? { kind: "none" };
}

/** The Luhn check: the digits' sum, every second one from the right doubled, is a multiple of ten. */
function passesLuhn(digits: string): boolean {
  let sum = 0;
  for (let at = 0; at < digits.length; at += 1) {
    const digit = digits.charCodeAt(digits.length - 1 - at) - 48;
    const doubled = at % 2 === 1 ? digit * 2 : digit;
    sum += doubled > 9 ? doubled - 9 : doubled;
  }
  return sum % 10 === 0;
}

const judged = new Map<string, boolean>();

/** Whether the library says that these digits, whose leading digits one network holds, are a card number. */
export function judge(digits: string, network: Leading): boolean {
  if (network.kind !== "one") return false;
  const key = `${network.type}/${digits.length}/${passesLuhn(digits)}`;
  let valid = judged.get(key);
  if (valid === undefined) {
    valid = cardValidator.number(digits).isValid;
    judged.set(key, valid);
  }
  return valid;
}
