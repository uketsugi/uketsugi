/** Taking a person out of a group, asked about first, and what a change to a group asks the dashboard to read again. */
import { EVERYONE } from "@uketsugi/contracts";
import { useQuery, type QueryClient } from "@tanstack/react-query";
import { capabilitiesQuery, groupsQuery } from "../api.ts";
import { leaveGroup, removeFromGroup } from "../api-team.ts";
import { ChangeDialog } from "../dialog.tsx";
import { useChange } from "../shell.tsx";
import { Button } from "../ui.tsx";

/** What a change to a group asks to be read again. */
export const refreshGroups = (client: QueryClient) =>
  Promise.all([
    client.invalidateQueries({ queryKey: groupsQuery.queryKey }),
    client.invalidateQueries({ queryKey: ["projects"] }),
    client.invalidateQueries({ queryKey: ["facts"] }),
  ]);

/** Whether the server sells seats: where it does, leaving and removing say what becomes of one. */
export function useSeats(): boolean {
  return useQuery(capabilitiesQuery).data?.features.billing === true;
}

/** What is said before a person is taken out of `everyone`: the edition says what becomes of them. */
function Gone({ name, signsIn, seats }: { name: string; signsIn: boolean; seats: boolean }) {
  if (!signsIn) {
    return (
      <>
        {name}’s access to this server ends at once: every key and token of theirs stops working.
        What they shared stays here, under their name. What was private to them stays too, and
        nobody can reach it. This cannot be undone.
      </>
    );
  }
  return (
    <>
      {name} keeps what is private and goes on alone, in an organization of their own, with the same
      sign-in. What they shared stays here, under their name.
      {seats ? (
        <>
          {" "}
          Their seat is free at once for the next person. What you pay does not go down until you
          lower the seats on the Plan page.
        </>
      ) : null}
    </>
  );
}

/**
 * Takes one person out of a group, asked about first. Out of `everyone` is out of the
 * organization: where people sign in through a provider the person goes on alone with what is
 * private, and on a server with keys of its own their access ends; the question says which.
 */
export function Remove({
  group,
  person,
  name,
  signsIn,
}: {
  group: string;
  person: string;
  name: string;
  signsIn: boolean;
}) {
  const removed = useChange((csrf) => removeFromGroup(group, person, csrf), refreshGroups);
  const seats = useSeats();
  const out = group === EVERYONE;
  return (
    <ChangeDialog
      mutation={removed}
      trigger={
        <Button
          size="sm"
          tone="danger"
          aria-label={out ? `Remove ${name}` : `Take ${name} out of ${group}`}
        />
      }
      triggerText={out ? "Remove" : "Take out"}
      title={out ? `Remove ${name}?` : `Take ${name} out of ${group}?`}
      keep={out ? "Keep them" : "Keep them in"}
      text={out ? `Remove ${name}` : `Take ${name} out`}
      tone={out ? "destroy" : "primary"}
    >
      {out ? (
        <Gone name={name} signsIn={signsIn} seats={seats} />
      ) : (
        <>
          {name} will no longer read what is shared with {group}, and the projects {group} owns
          close to them. What they wrote there stays theirs: they can see, export and delete it on
          their Projects page. They stay in the organization, and you can add them to the group
          again.
        </>
      )}
    </ChangeDialog>
  );
}

/**
 * A member leaves a group by themselves, asked about first, with what they lose and what they
 * keep: as when they are taken out. The one who runs the organization is told how, instead.
 */
export function LeaveGroup({
  group,
  administrator,
  alone,
}: {
  group: string;
  /** Whether the person made the organization, and cannot leave a group that has others in it. */
  administrator: boolean;
  /** Whether nobody else is in the group. */
  alone: boolean;
}) {
  const left = useChange((csrf) => leaveGroup(group, csrf), refreshGroups);
  if (administrator && !alone) {
    return (
      <p className="text-ink-muted">
        You made this organization, so you can leave {group} only after you have handed the
        organization to another person, below.
      </p>
    );
  }
  return (
    <ChangeDialog
      mutation={left}
      trigger={<Button tone="danger" aria-label={`Leave ${group}`} />}
      triggerText={`Leave ${group}…`}
      title={`Leave ${group}?`}
      keep="Stay in it"
      text={`Leave ${group}`}
    >
      You will no longer read what is shared with {group}, and the projects {group} owns close to
      you. What you wrote there stays yours: you can see, export and delete it on your Projects
      page. You stay in the organization, and the person who runs it can add you to {group} again.
    </ChangeDialog>
  );
}
