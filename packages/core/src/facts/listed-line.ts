/**
 * The line that checks a finding, made of nothing but commands that Grok runs unasked. Its list
 * holds `git diff`, `git ls-files`, `ls`, `grep`, `pwd`, `hostname`, `tr` and `echo`; at `find`,
 * `uname`, a `!`, a variable set before a command or the short `-o` of git's it asks, and with nobody to ask, or at a No,
 * the whole run ends without an answer. Each line says unchanged only where the one it stands in
 * for does (`rests-on.ts`), and the tests of that one run them both.
 */
const NAMED_ON_A_MAC = /^\/(?:Users|Volumes|private)\//;

/** A number that is smaller, written as `grep` reads it: each digit in turn is lower, and whatever follows is free. */
function below(limit: number): string {
  const digits = String(limit);
  const lower = [...digits].flatMap((digit, at) => {
    const upTo = Number(digit) - 1;
    if (at === 0 || upTo < 0) return [];
    return [`${digits.slice(0, at)}${upTo === 0 ? "0" : `[0-${upTo}]`}`];
  });
  return `(${lower.join("|")})[0-9]*`;
}

/** What is asked of `ls`: which places, whether all that is in them, and which names there, where it is not every one. */
export interface Listed {
  readonly places: string;
  readonly deep: boolean;
  /** The names as `grep` reads them. */
  readonly names?: string;
}

/**
 * As many files as there were, each with its last change before the time, in the folder that was
 * looked at: `find`'s check, read off a list that gives a change as seconds between colons.
 */
export function byList(
  at: string,
  { places, deep, names }: Listed,
  { count, since }: { readonly count: number; readonly since: string },
  quoted: (word: string) => string,
): string {
  const older = `:${below(Math.floor(Date.parse(since) / 1000))}: `;
  // The `ls` of a Mac writes a time as it is told by another option than GNU's.
  const ls = (flags: string, place: string) =>
    `ls -${flags} ${NAMED_ON_A_MAC.test(at) ? "-D :%s:" : "--time-style=+:%s:"} ${place} 2>/dev/null`;
  const asMany = (kind: string, end: string) => {
    const name = names === undefined ? "" : `${names}${end}`;
    return `${ls(`Agocq${deep ? "R" : ""}`, places)} | grep -cE '^${kind}${name}' | grep -qx ${count}`;
  };
  return [
    `${ls("dgo", ".")} | grep -qvE '${older}' || ${ls("dgoc", ".")} | grep -qE '${older}'`,
    `pwd -P | grep -qxF ${quoted(at)}`,
    asMany(`-[^:]*${older}`, "$"),
    asMany("[^d][^:]*:[0-9]+: ", "( -> .*)?$"),
  ].join(" && ");
}
