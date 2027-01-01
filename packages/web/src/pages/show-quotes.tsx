/**
 * What a person does with the words they said before the fact is shown to the group: nothing, and
 * the group does not read them; show them as they are; or show only part. One question for each
 * quote, asked the same way on a fact's page and on the page that shows several facts.
 */
import type { Citation, FactsShowing, ShowableList, Showing } from "@uketsugi/contracts";
import { useId } from "react";
import type { ReactNode } from "react";

type QuoteChoice = NonNullable<FactsShowing["facts"][number]["quotes"]>[number];

/** What is chosen for one quote: kept back (the start), as it is, or a part of it (the text kept). */
export interface QuotePick {
  readonly mode: "withheld" | "as_said" | "part";
  readonly text: string;
}

/** The choices made, by where the quote is: the words it belongs to, and its place among that fact's citations. */
export type QuotePicks = Readonly<Record<string, QuotePick>>;

const keyOf = (words: number, citation: number): string => `${words}:${citation}`;

/** The quotes the person releases, as the server is told them: those not shown are not named. */
export function choicesOf(picks: QuotePicks): QuoteChoice[] {
  return Object.entries(picks).flatMap(([key, pick]) => {
    const [words = 0, citation = 0] = key.split(":").map(Number);
    if (pick.mode === "withheld") return [];
    return [pick.mode === "part" ? { words, citation, quote: pick.text } : { words, citation }];
  });
}

/** Every quote of the fact that goes out with the choices made, as the group would read it: the words, and no more. */
export function quotesGoing(showing: ShowableList["facts"][number]["showing"], picks: QuotePicks) {
  return [showing.said, ...showing.merged].flatMap((words, at) =>
    words.citations.flatMap((citation, index) => {
      const pick = picks[keyOf(at, index)];
      if (citation.quote === undefined || pick === undefined) return [];
      if (pick.mode === "part") return [pick.text];
      return pick.mode === "as_said" ? [citation.quote] : [];
    }),
  );
}

/** Whether a part was chosen and nothing is left of it: there is nothing to show of it yet. */
export function emptyPart(picks: QuotePicks): boolean {
  return Object.values(picks).some((pick) => pick.mode === "part" && pick.text.trim() === "");
}

const OPTIONS = [
  ["withheld", "Keep my words back"],
  ["as_said", "Show my words as I said them"],
  ["part", "Show only part of my words (the rest is taken out of my own copy too)"],
] as const;

/** What the group reads, for the choice made, in a line. */
const RESULT = {
  withheld:
    "The group will not read your words. It will see that you left them out. You keep them.",
  as_said: "The group will read your words exactly as written above.",
  part: "The group will read only this, and will see that you shortened your words.",
} as const;

/** The question about one quote: what the group will read of the words the person said. */
function QuoteQuestion(props: {
  quote: string;
  pick: QuotePick | undefined;
  onPick: (pick: QuotePick) => void;
}) {
  const name = useId();
  const pick = props.pick ?? { mode: "withheld", text: props.quote };
  return (
    <fieldset className="space-y-2">
      <legend className="font-medium">Your words, as you said them</legend>
      <blockquote className="border-l-2 border-line-strong pl-3 whitespace-pre-wrap">
        “{props.quote}”
      </blockquote>
      {OPTIONS.map(([mode, words]) => (
        <label key={mode} className="flex min-h-9 items-center gap-2">
          <input
            type="radio"
            name={name}
            checked={pick.mode === mode}
            onChange={() => props.onPick({ mode, text: pick.text })}
            className="size-4 accent-accent"
          />
          {words}
        </label>
      ))}
      {pick.mode === "part" ? (
        <div className="space-y-1">
          <label htmlFor={`${name}-part`} className="block text-ink-muted">
            Take out what you do not want read. Keep the rest as you said it, and put … where you
            cut.
          </label>
          <textarea
            id={`${name}-part`}
            value={pick.text}
            rows={4}
            onChange={(event) => props.onPick({ mode: "part", text: event.target.value })}
            className="w-full rounded-md border border-line-strong bg-surface p-2"
          />
        </div>
      ) : null}
      <p className="text-ink-muted">{RESULT[pick.mode]}</p>
    </fieldset>
  );
}

/**
 * What draws a person's words in the place of a quote: the question for each quote of a person's,
 * the quote as it is for any other. `words` is where the fact is among what is shown (0 the fact,
 * 1 and on the duplicates merged into it).
 */
export function quoteQuestion(
  words: number,
  picks: QuotePicks,
  onPick: (key: string, pick: QuotePick) => void,
  released: Showing["released"],
): (citation: Citation, index: number) => ReactNode {
  return (citation, index) =>
    citation.kind === "person" && citation.quote !== undefined ? (
      released.some((one) => one.words === words && one.citation === index) ? (
        <>
          <blockquote className="border-l-2 border-line-strong pl-3 whitespace-pre-wrap">
            “{citation.quote}”
          </blockquote>
          <p className="text-ink-muted">The group can read these words.</p>
        </>
      ) : (
        <QuoteQuestion
          quote={citation.quote}
          pick={picks[keyOf(words, index)]}
          onPick={(pick) => onPick(keyOf(words, index), pick)}
        />
      )
    ) : undefined;
}
