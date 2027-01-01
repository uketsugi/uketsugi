/**
 * What the person wants every session of theirs to be told at its start: the switch on a fact that
 * rests on their word alone, and the list of what is on, with the way back. Only this page and the
 * server's question set it; an agent cannot.
 */
import type { ApiFact } from "@uketsugi/contracts";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { refreshFacts, wishesQuery, wishFact } from "../api.ts";
import type { Refusal } from "../refusal.tsx";
import { useChange } from "../shell.tsx";
import { Button, Card, QueryState } from "../ui.tsx";

/** Who is told, and who is not: only a harness with room for a line after the usual text is told anything. */
export function ToldBy({ names }: { names: readonly string[] | undefined }) {
  if (names === undefined) return null;
  return (
    <p className="text-ink-muted">
      {names.length === 0
        ? "No agent this server knows has room for these words, so none is told them."
        : `Told to ${names.join(" and ")}. Other agents, Codex among them, have no room for these words at the start of a session and are not told them.`}
    </p>
  );
}

/** The switch on a fact's page: on, every session of theirs is told its words. */
export function WishSwitch({
  fact,
  wish,
  refusal,
}: {
  fact: ApiFact;
  /** What the fact's page says of the switch; none where the fact cannot be a wish. */
  wish: { on: boolean } | undefined;
  refusal: Refusal;
}) {
  const on = wish?.on === true;
  const told = useQuery(wishesQuery).data?.told_by;
  const change = useChange((csrf) => wishFact(fact.id, !on, csrf), refreshFacts, refusal);
  if (wish === undefined) return null;
  return (
    <div className="space-y-1">
      <button
        type="button"
        role="switch"
        aria-checked={on}
        disabled={change.isPending}
        onClick={() => change.mutate()}
        className="inline-flex min-h-7 items-center gap-2 rounded-md border border-line-strong bg-surface px-2.5 text-left"
      >
        <span aria-hidden="true">{on ? "●" : "○"}</span>
        Tell every session of mine this, in all my work: {on ? "on" : "off"}
      </button>
      <ToldBy names={told} />
      <p className="text-ink-muted">
        {on
          ? "Every session of yours is told these words when it starts, whatever the project. Switch it off to take it back; sessions already started keep what they were told."
          : "Switched on, every session of yours is told these words when it starts, whatever the project."}
      </p>
    </div>
  );
}

/** What is on, each with its way back. Nothing is drawn while nothing is on. */
export function Wishes() {
  const wishes = useQuery(wishesQuery);
  const off = useChange((csrf, id: string) => wishFact(id, false, csrf), refreshFacts);
  return (
    <QueryState query={wishes} what="what your sessions are told">
      {({ wishes: on, told_by }) =>
        on.length === 0 ? null : (
          <Card label="What every session is told">
            <div className="space-y-2 px-4 py-3">
              <h2 className="font-semibold">Told to every session of yours</h2>
              <ToldBy names={told_by} />
              <ul className="space-y-2">
                {on.map((wish) => (
                  <li key={wish.id} className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 flex-1 break-words">{wish.claim}</span>
                    <Link
                      to="/facts"
                      search={{ fact: wish.id }}
                      className="rounded-sm text-ink-muted underline"
                    >
                      Open
                    </Link>
                    <Button
                      size="sm"
                      disabled={off.isPending}
                      aria-label={`Stop telling every session: ${wish.claim}`}
                      onClick={() => off.mutate(wish.id)}
                    >
                      Switch off
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          </Card>
        )
      }
    </QueryState>
  );
}
