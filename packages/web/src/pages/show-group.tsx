/**
 * Showing what is the person's to the group a project is shared with: everything of theirs the
 * group does not read yet, each with the exact words it would read, and one press to show what
 * they chose. Written for a person who is not a programmer, on a telephone: one column, large
 * things to press, and no word of the code.
 */
import { EVERYONE_WORDS, type FactsShown, type ShowableList } from "@uketsugi/contracts";
import { useQuery } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { useState } from "react";
import { projectsQuery, refreshFacts, showableQuery, showFacts } from "../api.ts";
import { ConfirmDialog } from "../dialog.tsx";
import { Page, useChange } from "../shell.tsx";
import { Button, Card, count, Empty, ErrorPanel, Key, Mark, QueryState, SEEN_BY } from "../ui.tsx";
import { Said } from "./fact-showing.tsx";
import {
  choicesOf,
  emptyPart,
  quotesGoing,
  type QuotePick,
  type QuotePicks,
} from "./show-quotes.tsx";

const route = getRouteApi("/show");

/** The people who would read it, in words: the server says `everyone in your organization` for the default group, and a group's name for any other. */
const readers = (group: string): string =>
  group === EVERYONE_WORDS ? group : `everyone in ${group}`;
const sentenceOf = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

type Item = ShowableList["facts"][number];

/** Why a fact is not chosen with the rest, in the person's words. */
function lookFirst(item: Item): string | null {
  if (!item.look_first) return null;
  return item.showing.holds_contact === true
    ? "Holds a phone number or an e-mail address. Read it before you choose it."
    : "A duplicate of it was merged in, and is shown with it. Read it before you choose it.";
}

/** Where what the fact rests on is, in a word. */
function restsOn(item: Item): string {
  return item.on_file === true
    ? "Rests on a file or a document only you can open."
    : "Rests on what you told your agent.";
}

/** One thing of the person's: whether it is chosen, the exact words, and what to do with the words they said. */
function Offered(props: {
  item: Item;
  chosen: boolean;
  picks: QuotePicks;
  onChoose: (chosen: boolean) => void;
  onPick: (key: string, pick: QuotePick) => void;
}) {
  const { item } = props;
  const first = lookFirst(item);
  return (
    <Card label={item.showing.said.claim}>
      <div className="space-y-3 p-4">
        <h2 className="sr-only">{item.showing.said.claim}</h2>
        <label className="flex min-h-11 items-center gap-3 font-semibold">
          <input
            type="checkbox"
            checked={props.chosen}
            aria-label={`Show this: ${item.showing.said.claim}`}
            onChange={(event) => props.onChoose(event.target.checked)}
            className="size-5 shrink-0 accent-accent"
          />
          Show this
        </label>
        <p className="flex flex-wrap items-center gap-2 text-ink-muted">
          {restsOn(item)}
          {first === null ? null : <Mark look={SEEN_BY.private}>Look first</Mark>}
        </p>
        {first === null ? null : <p className="font-medium">{first}</p>}
        <Said
          showing={item.showing}
          from="Where it comes from"
          choosing={{ picks: props.picks, onPick: props.onPick, released: item.showing.released }}
        />
      </div>
    </Card>
  );
}

/** What one press showed, and what it did not and why. */
function Outcome({ result, onClose }: { result: FactsShown; onClose: () => void }) {
  return (
    <div role="status" className="space-y-2 rounded-lg border border-line bg-surface p-4">
      <p className="font-semibold">
        {result.shown.length === 0
          ? "Nothing was shown."
          : `${count(result.shown.length, "thing")} shown.`}
      </p>
      {result.not_shown.map((one) => (
        <p key={one.id}>
          <span className="font-medium">Not shown:</span> {one.what}
        </p>
      ))}
      <Button size="sm" onClick={onClose}>
        Close this
      </Button>
    </div>
  );
}

/**
 * The last step's reading: each thing chosen, and under it the words of the person's own that go
 * out with it, word for word, or that none do. The things and the count agree.
 */
function Going({ going, picks }: { going: Item[]; picks: Readonly<Record<string, QuotePicks>> }) {
  const things = going
    .map((item) => ({ item, words: quotesGoing(item.showing, picks[item.id] ?? {}) }))
    // The things that carry the person's words come first, so that nobody looks for them among many.
    .sort((a, b) => Number(b.words.length > 0) - Number(a.words.length > 0));
  const carrying = things.filter((thing) => thing.words.length > 0).length;
  return (
    <div className="space-y-3">
      <p className="font-medium">
        {carrying === 0
          ? "None of your own words goes out."
          : `${carrying} of the ${going.length} ${going.length === 1 ? "thing" : "things"} ${carrying === 1 ? "carries" : "carry"} your own words, exactly as you said them. The group will read those words, which come first below.`}
      </p>
      <ol className="space-y-4">
        {things.map(({ item, words }) => (
          <li key={item.id} className="space-y-1.5 border-t border-line pt-3">
            <p>
              <span className="text-ink-muted">Fact: </span>
              <b>{item.showing.said.claim}</b>
            </p>
            {words.length === 0 ? (
              <p className="text-ink-muted">
                Your words stay yours. The group will see that you left them out.
              </p>
            ) : (
              words.map((text, at) => (
                <div key={at} className="space-y-1">
                  <p className="text-ink-muted">You said, and they will read:</p>
                  <blockquote className="border-l-2 border-line-strong pl-3 whitespace-pre-wrap">
                    “{text}”
                  </blockquote>
                </div>
              ))
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** The press: asks first, then shows what was chosen, with the quotes the person released. */
function ShowBar(props: {
  going: Item[];
  group: string;
  picks: Readonly<Record<string, QuotePicks>>;
  onDone: (result: FactsShown) => void;
}) {
  const { going, group, picks } = props;
  const [open, setOpen] = useState(false);
  const shown = useChange(
    (csrf, facts: Item[]) =>
      showFacts(
        {
          facts: facts.map((item) => ({
            id: item.id,
            token: item.showing.token,
            quotes: choicesOf(picks[item.id] ?? {}),
          })),
        },
        csrf,
      ),
    refreshFacts,
  );
  const unfinished = going.some((item) => emptyPart(picks[item.id] ?? {}));
  return (
    <div className="sticky bottom-0 space-y-2 border-t border-line bg-surface py-3">
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        trigger={
          <Button tone="primary" disabled={going.length === 0 || unfinished || shown.isPending} />
        }
        triggerText={
          going.length === 0 ? "Choose what to show" : `Show ${going.length} to ${readers(group)}…`
        }
        title={`Show ${count(going.length, "thing")} to ${readers(group)}?`}
        keep="Not yet"
        change={{
          text: "Show them",
          tone: "primary",
          disabled: shown.isPending,
          onClick: () =>
            shown.mutate(going, {
              onSuccess: (result) => {
                setOpen(false);
                props.onDone(result);
              },
            }),
        }}
        {...(shown.isError ? { failure: <ErrorPanel error={shown.error} /> } : {})}
      >
        <p>
          {sentenceOf(readers(group))} will read the {count(going.length, "thing")} you chose, under
          your name.
        </p>
        <Going going={going} picks={picks} />
      </ConfirmDialog>
      {unfinished ? (
        <p className="text-ink-muted">
          You chose to show part of your words, and none is left. Write what to keep, or choose
          another way.
        </p>
      ) : null}
    </div>
  );
}

/** The list, the choosing and the press. */
function Chooser({ data, project }: { data: ShowableList & { group: string }; project: string }) {
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [picks, setPicks] = useState<Readonly<Record<string, QuotePicks>>>({});
  const [done, setDone] = useState<FactsShown | null>(null);
  const ready = data.facts.filter((item) => !item.look_first);
  const going = data.facts.filter((item) => chosen.has(item.id));
  const toggle = (id: string, on: boolean) =>
    setChosen((was) => new Set(on ? [...was, id] : [...was].filter((one) => one !== id)));
  if (data.facts.length === 0 && done === null) {
    return (
      <Empty
        sentence={`Nothing of yours is waiting: everything you told your agents here is already read by ${readers(data.group)}, or cannot be shown.`}
      />
    );
  }
  return (
    <div className="space-y-4">
      {done === null ? null : <Outcome result={done} onClose={() => setDone(null)} />}
      <p>
        {count(data.facts.length, "thing")} you told your agents{" "}
        {data.facts.length === 1 ? "is" : "are"} yours alone: nobody else can read{" "}
        {data.facts.length === 1 ? "it" : "them"} yet.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          onClick={() => setChosen(new Set(ready.map((item) => item.id)))}
          disabled={ready.length === 0}
        >
          Choose all ({ready.length})
        </Button>
        <Button onClick={() => setChosen(new Set())} disabled={chosen.size === 0}>
          Choose none
        </Button>
      </div>
      {data.facts.map((item) => (
        <Offered
          key={`${item.id} ${item.showing.token}`}
          item={item}
          chosen={chosen.has(item.id)}
          picks={picks[item.id] ?? {}}
          onChoose={(on) => toggle(item.id, on)}
          onPick={(key, pick) =>
            setPicks((was) => ({ ...was, [item.id]: { ...was[item.id], [key]: pick } }))
          }
        />
      ))}
      <ShowBar
        going={going}
        group={data.group}
        picks={picks}
        onDone={(result) => {
          setDone(result);
          setChosen(new Set());
        }}
      />
      <p>
        <Link to="/projects" className="underline">
          Back to your projects
        </Link>
        {" · "}
        <Link to="/facts" search={{ project }} className="underline">
          See this project’s facts
        </Link>
      </p>
    </div>
  );
}

export function ShowPage() {
  const { project } = route.useSearch();
  const name = useQuery(projectsQuery).data?.projects.find((one) => one.key === project);
  const list = useQuery({ ...showableQuery(project ?? ""), enabled: project !== undefined });
  return (
    <Page
      title="Show what is yours"
      lead="What you tell your agents in a shared project stays yours until you choose to show it. Choose what the people you share it with may read."
    >
      {project === undefined ? (
        <Empty
          sentence={
            <>
              Choose a shared project first, on{" "}
              <Link to="/projects" className="underline">
                the Projects page
              </Link>
              .
            </>
          }
        />
      ) : (
        <div className="space-y-4">
          <p>
            Project:{" "}
            {name?.name === null || name?.name === undefined ? (
              <Key text={project} />
            ) : (
              <b>{name.name}</b>
            )}
          </p>
          <QueryState query={list} what="what is yours">
            {(data) =>
              data.group === null ? (
                <Empty
                  sentence={
                    <>
                      This project is private, so there is nobody to show anything to. Share it on{" "}
                      <Link to="/projects" className="underline">
                        the Projects page
                      </Link>{" "}
                      first.
                    </>
                  }
                />
              ) : (
                <Chooser key={project} data={{ ...data, group: data.group }} project={project} />
              )
            }
          </QueryState>
        </div>
      )}
    </Page>
  );
}
