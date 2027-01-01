/**
 * Join: the page a person lands on after opening a team's invitation link. It says what joining
 * does before anything is done; only the person's own press on the button joins them, to the team
 * this page shows. The link's secret is in the address after the `#`, which a browser never sends
 * to a server: the page sends it itself, in a request's body, with the session's own check.
 */
import type { JoinLook } from "@uketsugi/contracts";
import { useQuery } from "@tanstack/react-query";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { TriangleAlert } from "lucide-react";
import { useState } from "react";
import { somebodyElse } from "../api.ts";
import { joinTeam, lookAtInvitation } from "../api-team.ts";
import { Page, useChange, useSession } from "../shell.tsx";
import { Button, ErrorPanel, QueryState, submitOnce, TextBox } from "../ui.tsx";

const NUMBERS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];

/** How many are in the team, in the words the page uses for a small number. */
function peopleIn(people: number): string {
  const many = NUMBERS[people] ?? String(people);
  return `${many} ${people === 1 ? "person is" : "people are"} in this team.`;
}

/** What the person is told of the facts they will no longer be able to read. */
function unreadable(facts: number): string {
  return facts === 1
    ? "1 fact in your present organization was written by a person who has left it. You will not be able to read it after you join."
    : `${facts} facts in your present organization were written by people who have left it. You will not be able to read them after you join.`;
}

/** What joining does, before anything is done: each promise with its lead in bold. */
const promises = (admin: string): readonly (readonly [string, string])[] => [
  [
    "Your memory comes with you and stays private.",
    `Nobody in the team can see it, ${admin} included.`,
  ],
  [
    "You choose what to share, one project at a time.",
    "When you share a project, your teammates also see the facts you recorded there earlier that they could check for themselves. What you told your agents stays yours until you open the fact and show it.",
  ],
  [
    "The administrator can read what is shared in any group.",
    "They can add themselves to any group in the team and read everything shared there, what was shared before as well. The people of the group see it on the Groups page when it happens.",
  ],
  [
    "You join the group everyone.",
    "An administrator adds you to other groups; the Groups page shows which you are in.",
  ],
  ["Your agents stay connected.", "You do not have to set anything up again."],
  ["You can leave later.", "What you shared stays with the team. Everything else leaves with you."],
];

function Refusal({ text }: { text: string }) {
  return (
    <div
      role="alert"
      className="flex gap-3 rounded-lg border border-danger bg-danger-soft p-4 text-danger-ink"
    >
      <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
      <p className="font-semibold">{text}</p>
    </div>
  );
}

/** The invitation as shown: what joining does, the name to be known by and the two buttons. */
function Offer({ shown, secret }: { shown: JoinLook; secret: string }) {
  const [typed, setTyped] = useState<string | null>(null);
  const navigate = useNavigate();
  const joining = useChange(
    (token, name: string) => joinTeam({ invitation: secret, name }, token),
    // The person is in another organization now, and the page they were on goes with what it knew.
    (client) => {
      void navigate({ to: "/projects" });
      return somebodyElse(client);
    },
  );
  const owner = `${shown.team ?? "the administrator"}’s`;
  const name = typed ?? shown.your_name ?? "";
  const busy = name.trim() === "" || joining.isPending;
  return (
    <form onSubmit={submitOnce(busy, () => joining.mutate(name))} className="max-w-xl space-y-5">
      <div className="space-y-1">
        <label htmlFor="join-name" className="font-medium">
          Your name in the team
        </label>
        <div>
          <TextBox
            id="join-name"
            required
            maxLength={80}
            autoComplete="off"
            value={name}
            onText={setTyped}
            width="w-64"
          />
        </div>
        <p className="text-ink-muted">
          Your teammates see this name, and what you choose to share from then on. Nothing else of
          yours.
        </p>
      </div>
      <ul className="list-disc space-y-2 pl-5">
        {promises(shown.team ?? "the administrator").map(([lead, rest]) => (
          <li key={lead}>
            <strong>{lead}</strong> {rest}
          </li>
        ))}
      </ul>
      {shown.unreadable_facts > 0 ? (
        <p role="note" className="font-medium">
          {unreadable(shown.unreadable_facts)}
        </p>
      ) : null}
      {shown.ends === null ? null : (
        <p role="note" className="font-medium">
          {shown.ends}
        </p>
      )}
      {joining.isError ? <ErrorPanel brief error={joining.error} /> : null}
      <div className="flex gap-2">
        <Button type="submit" tone="primary" disabled={busy}>
          {`Join ${owner} team`}
        </Button>
        <Button type="button" onClick={() => void navigate({ to: "/" })}>
          Not now
        </Button>
      </div>
    </form>
  );
}

export function JoinPage() {
  const secret = useLocation({ select: (location) => location.hash });
  const { csrf } = useSession();
  const look = useQuery({
    queryKey: ["join", secret],
    queryFn: () => lookAtInvitation({ invitation: secret }, csrf),
    enabled: secret !== "",
    gcTime: 0,
  });
  if (secret === "") {
    return (
      <Page title="This invitation" lead="">
        <Refusal text="This link does not work: the end of it is missing. A mail program can cut a long link short. Open it from the mail again and copy the whole of it, or ask for a new one." />
      </Page>
    );
  }
  return (
    <QueryState query={look} what="the invitation">
      {(shown) => (
        <Page
          title={shown.refusal === null ? `Join ${shown.team}’s team` : "This invitation"}
          lead={shown.refusal === null ? peopleIn(shown.people) : ""}
        >
          {shown.refusal === null ? (
            <Offer shown={shown} secret={secret} />
          ) : (
            <Refusal text={shown.refusal} />
          )}
        </Page>
      )}
    </QueryState>
  );
}
