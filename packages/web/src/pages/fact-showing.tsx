/**
 * What a person may show of what they told their agent, on the page of the fact: the question,
 * asked with everything that would be shown, and the way back from what they showed.
 */
import type { ApiFact, ShownWords, Showing } from "@uketsugi/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { refreshFacts, showFact, takeBackFact } from "../api.ts";
import type { Refusal } from "../refusal.tsx";
import { useChange } from "../shell.tsx";
import { Ago, Button } from "../ui.tsx";
import { ChangeDialog } from "../dialog.tsx";
import { Citations } from "./fact-citations.tsx";

/** Everything the group would read of one fact: the page draws it from the words the server names, and from nothing else. */
function Words({ words }: { words: ShownWords }) {
  return (
    <div className="space-y-2">
      <p className="font-medium">{words.claim}</p>
      {words.detail === null ? null : <p className="whitespace-pre-wrap">{words.detail}</p>}
      {words.question === null ? null : (
        <p>
          <span className="text-ink-muted">Recorded to answer: </span>“{words.question}”
        </p>
      )}
      <Citations citations={words.citations} />
    </div>
  );
}

/** The fact as the group would read it, and the duplicates merged into it that are shown with it. */
function Said({ showing }: { showing: Showing }) {
  return (
    <div className="mt-2 space-y-2 rounded-md border border-line p-3">
      <Words words={showing.said} />
      {showing.merged.map((words, index) => (
        <div key={`${index} ${words.claim}`} className="space-y-2 border-t border-line pt-2">
          <p className="text-ink-muted">A duplicate merged into it:</p>
          <Words words={words} />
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
  const show = useChange(
    (csrf) =>
      showFact(fact.id, token, csrf).catch(async (error: unknown) => {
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
      triggerText={whole ? `Show this fact to ${group}…` : "Show my words too…"}
      title={whole ? `Show this fact to ${group}?` : `Show your words in this fact to ${group}?`}
      keep="Keep it private"
      text="Show it"
      detail={<Said showing={showing} />}
    >
      Everyone in the group will see all of this, under your name:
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
        .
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
  return showing.state === "offer" ? (
    <Show fact={fact} showing={showing} refusal={refusal} />
  ) : (
    <TakeBack fact={fact} showing={showing} refusal={refusal} />
  );
}
