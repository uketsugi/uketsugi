/**
 * What a person may show of what they told their agent, on the page of the fact: the question,
 * asked with everything that would be shown, and the way back from what they showed.
 */
import type { ApiFact, Citation, ShownWords, Showing } from "@uketsugi/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { refreshFacts, showFact, takeBackFact } from "../api.ts";
import type { Refusal } from "../refusal.tsx";
import { useChange } from "../shell.tsx";
import { Ago, Button } from "../ui.tsx";
import { ChangeDialog } from "../dialog.tsx";
import { Citations } from "./fact-citations.tsx";
import { choicesOf, quoteQuestion, type QuotePick, type QuotePicks } from "./show-quotes.tsx";

/** How the person answers the question about a quote of theirs. */
interface Choosing {
  readonly picks: QuotePicks;
  readonly onPick: (key: string, pick: QuotePick) => void;
  /** Which quotes the group reads already: they are not asked about again. */
  readonly released: Showing["released"];
}

/** Everything the group would read of one fact: the page draws it from the words the server names, and from nothing else. */
export function Words({
  words,
  at,
  choosing,
  from,
}: {
  words: ShownWords;
  /** The heading over where the fact comes from, for a page that says it in plain words. */
  from?: string;
  /** Where these words are among what is shown: 0 the fact, 1 and on the duplicates merged into it. */
  at: number;
  choosing?: Choosing;
}) {
  return (
    <div className="space-y-2">
      <p className="font-medium">{words.claim}</p>
      {words.detail === null ? null : <p className="whitespace-pre-wrap">{words.detail}</p>}
      {words.question === null ? null : (
        <p>
          <span className="text-ink-muted">Recorded to answer: </span>“{words.question}”
        </p>
      )}
      <Citations
        title={from ?? "Citations"}
        plain={from !== undefined}
        citations={words.citations}
        {...(choosing === undefined
          ? {}
          : { quoteOf: quoteQuestion(at, choosing.picks, choosing.onPick, choosing.released) })}
      />
    </div>
  );
}

/** The fact as the group would read it, and the duplicates merged into it that are shown with it. */
export function Said({
  showing,
  choosing,
  from,
}: {
  showing: Showing;
  choosing?: Choosing;
  from?: string;
}) {
  return (
    <div className="mt-2 space-y-2 rounded-md border border-line p-3">
      <Words
        words={showing.said}
        at={0}
        {...(choosing === undefined ? {} : { choosing })}
        {...(from === undefined ? {} : { from })}
      />
      {showing.merged.map((words, index) => (
        <div key={`${index} ${words.claim}`} className="space-y-2 border-t border-line pt-2">
          <p className="text-ink-muted">A duplicate merged into it:</p>
          <Words
            words={words}
            at={index + 1}
            {...(choosing === undefined ? {} : { choosing })}
            {...(from === undefined ? {} : { from })}
          />
        </div>
      ))}
    </div>
  );
}

/** What a button of the showing needs: the fact, how it is shown, and where a refusal is kept. */
interface ShowingProps {
  readonly fact: ApiFact;
  readonly showing: Showing;
  readonly refusal: Refusal;
}

/**
 * What the person may show of what they told their agent, asked on their own screen with everything
 * that would be shown. The answer names the text they read: if the fact changed meanwhile, nothing
 * is shown and the question is asked again of the new text.
 */
export function Show({ fact, showing, refusal }: ShowingProps) {
  const client = useQueryClient();
  const { group, kind, token } = showing;
  const more = showing.state === "shown";
  const [picks, setPicks] = useState<QuotePicks>({});
  const choosing = {
    released: showing.released,
    picks,
    onPick: (key: string, pick: QuotePick) => setPicks({ ...picks, [key]: pick }),
  };
  const show = useChange(
    (csrf) =>
      showFact(fact.id, token, choicesOf(picks), csrf).catch(async (error: unknown) => {
        await refreshFacts(client);
        throw error;
      }),
    refreshFacts,
    refusal,
  );
  const whole = kind === "fact";
  return (
    <ChangeDialog
      mutation={show}
      tone="primary"
      trigger={<Button />}
      triggerText={
        more
          ? "Show the words I kept back…"
          : whole
            ? `Show this fact to ${group}…`
            : "Show my words too…"
      }
      title={
        more
          ? `Show more of your words to ${group}?`
          : whole
            ? `Show this fact to ${group}?`
            : `Show your words in this fact to ${group}?`
      }
      keep="Keep it private"
      text="Show it"
      detail={<Said showing={showing} choosing={choosing} />}
    >
      {more
        ? "Everyone in the group will read the words you choose to show, under your name:"
        : "Everyone in the group will read this, under your name. Your own words in it are read only where you choose to show them:"}
    </ChangeDialog>
  );
}

/** Takes back what the person showed, with what keeping a project private does to one fact. */
export function TakeBack({ fact, showing, refusal }: ShowingProps) {
  const back = useChange((csrf) => takeBackFact(fact.id, csrf), refreshFacts, refusal);
  return (
    <ChangeDialog
      mutation={back}
      trigger={<Button />}
      triggerText="Take it back…"
      title="Take back what you showed?"
      keep="Leave it shown"
      text="Take it back"
    >
      {showing.kind === "fact"
        ? "The fact goes back to being yours alone: others stop seeing it, their confirmations of it are dropped, and the facts that cite it are flagged. What others already read cannot be recalled."
        : "Your quoted words are hidden from everyone else again. The fact stays as it is. What others already read cannot be recalled."}
    </ChangeDialog>
  );
}

/** What the group reads of the person's own words in a fact they showed. */
const WORDS_NOTE = {
  none: "",
  withheld: "The group cannot read your own words in it: they are kept back.",
  partly: "The group can read some of your own words in it, and not the others.",
  shown: "The group can read your own words in it.",
} as const;

/** Beside each quote of the person's own, whether the group can read it: the fact's page says it where a fact has several. */
export function quoteReading(showing: Showing): (citation: Citation, index: number) => ReactNode {
  return (citation, index) => {
    if (citation.kind !== "person" || citation.quote === undefined) return undefined;
    const read = showing.released.some((one) => one.words === 0 && one.citation === index);
    return (
      <>
        <blockquote className="border-l-2 border-line-strong pl-3 whitespace-pre-wrap">
          “{citation.quote}”
        </blockquote>
        <p className="text-ink-muted">
          {read
            ? "The group can read these words."
            : "Kept back: the group cannot read these words."}
        </p>
      </>
    );
  };
}

/** What the person has done with the fact, said beside it: why only they see it, or when and to whom they showed it. */
export function ShowNote({
  showing,
  because,
}: {
  showing: Showing | undefined;
  /** Why only the person sees the fact, where the page says it beside the marks: not said twice. */
  because?: string;
}) {
  if (showing === undefined) return null;
  if (showing.state === "offer" && because === "has_contact") return null;
  if (showing.state === "shown") {
    return (
      <p className="text-ink-muted">
        You showed {showing.kind === "fact" ? "this fact" : "your words in it"} to {showing.group}
        {showing.shown_at === undefined ? null : (
          <>
            {" "}
            <Ago at={showing.shown_at} />
          </>
        )}
        . {WORDS_NOTE[showing.words]}
      </p>
    );
  }
  return (
    <p className="text-ink-muted">
      {showing.kind === "fact"
        ? "This fact rests on what you told your agent, or on a file or a document only you can open, so nobody else sees it until you show it."
        : "The words you quoted from a person are hidden from everyone else until you show them."}
      {showing.holds_contact === true
        ? " It also holds a phone number or an e-mail address, which goes no further until you show it."
        : null}
    </p>
  );
}

/** The button for what the person may do now: show it, or take back what they showed. */
export function ShowButton(props: {
  fact: ApiFact;
  showing: Showing | undefined;
  refusal: Refusal;
}) {
  const { fact, showing, refusal } = props;
  if (showing === undefined) return null;
  const more = showing.words === "withheld" || showing.words === "partly";
  if (showing.state === "offer") return <Show fact={fact} showing={showing} refusal={refusal} />;
  return (
    <>
      {more ? <Show fact={fact} showing={showing} refusal={refusal} /> : null}
      <TakeBack fact={fact} showing={showing} refusal={refusal} />
    </>
  );
}
