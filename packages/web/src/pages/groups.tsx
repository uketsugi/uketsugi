/**
 * Groups: the people of the organization a project can be shared with. Everyone is in `everyone`.
 * The person who made the organization makes other groups, says who is in them and, where people
 * sign in through a provider, makes the link that invites a person, and can hand the organization
 * to another of its people; everyone else sees the groups they are in and who is in them and,
 * where people sign in through a provider, can leave the team.
 */
import type { GroupList, JoinLinkRequest } from "@uketsugi/contracts";
import { useQuery, type QueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  accountContentsQuery,
  addToGroup,
  capabilitiesQuery,
  groupsQuery,
  handOver,
  leaveTeam,
  makeGroup,
  makeJoinLink,
  nameMyself,
  removeFromGroup,
  sessionQuery,
} from "../api.ts";
import { endsWords } from "../ends.ts";
import { Page, useChange, useSession } from "../shell.tsx";
import {
  Button,
  Card,
  CodeBlock,
  count,
  Empty,
  ErrorPanel,
  Said,
  QueryState,
  submitOnce,
  TextBox,
} from "../ui.tsx";
import { ChangeDialog } from "../dialog.tsx";
import { ADMINISTRATOR_CAN, Additions } from "./group-additions.tsx";

type Group = GroupList["groups"][number];

const refreshGroups = (client: QueryClient) =>
  Promise.all([
    client.invalidateQueries({ queryKey: groupsQuery.queryKey }),
    client.invalidateQueries({ queryKey: ["projects"] }),
    client.invalidateQueries({ queryKey: ["facts"] }),
  ]);

/** What a change of name reaches: the top bar, every list of people and the names beside what is shared. */
const refreshNames = (client: QueryClient) =>
  Promise.all([
    refreshGroups(client),
    client.invalidateQueries({ queryKey: sessionQuery.queryKey }),
  ]);

/** Whether the server sells seats: where it does, leaving and removing say what becomes of one. */
function useSeats(): boolean {
  return useQuery(capabilitiesQuery).data?.features.billing === true;
}

/**
 * Takes one person out of a group. Out of `everyone` is out of the organization: where people
 * sign in through a provider the person goes on alone with what is private, and the question says so.
 */
function Remove({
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
  const out = group === "everyone";
  if (out && signsIn) {
    return (
      <ChangeDialog
        mutation={removed}
        trigger={<Button size="sm" tone="danger" aria-label={`Take ${name} out of ${group}`} />}
        triggerText="Remove"
        title={`Remove ${name}?`}
        keep="Keep them"
        text={`Remove ${name}`}
      >
        {name} keeps what is private and goes on alone, in an organization of their own, with the
        same sign-in. What they shared stays here, under their name.
        {seats ? (
          <>
            {" "}
            Their seat is free at once for the next person. What you pay does not go down until you
            lower the seats on the Plan page.
          </>
        ) : null}
      </ChangeDialog>
    );
  }
  return (
    <Button
      size="sm"
      tone="danger"
      disabled={removed.isPending}
      aria-label={`Take ${name} out of ${group}`}
      onClick={() => removed.mutate()}
    >
      {out ? "Remove" : "Take out"}
    </Button>
  );
}

/** A choice among the organization's people. */
function PersonSelect(props: {
  id: string;
  people: GroupList["people"];
  person: string;
  onPerson: (id: string) => void;
}) {
  return (
    <select
      id={props.id}
      value={props.person}
      onChange={(event) => props.onPerson(event.target.value)}
      className="h-8 rounded-md border border-line-strong bg-surface px-2"
    >
      <option value="">Choose a person</option>
      {props.people.map((one) => (
        <option key={one.id} value={one.id}>
          {one.name}
        </option>
      ))}
    </select>
  );
}

/** Adds one of the organization's people to a group. */
function Add({ group, people }: { group: Group; people: GroupList["people"] }) {
  const [person, setPerson] = useState("");
  const added = useChange(
    (csrf) => addToGroup(group.name, { person }, csrf),
    async (client) => {
      setPerson("");
      await refreshGroups(client);
    },
  );
  const left = people.filter((one) => !group.members.some((member) => member.id === one.id));
  if (left.length === 0) return null;
  return (
    <form
      onSubmit={submitOnce(person === "" || added.isPending, added.mutate)}
      className="flex flex-wrap items-center gap-2"
    >
      <label htmlFor={`add-${group.name}`} className="font-medium">
        Add to {group.name}
      </label>
      <PersonSelect id={`add-${group.name}`} people={left} person={person} onPerson={setPerson} />
      <Button type="submit" disabled={person === "" || added.isPending}>
        Add
      </Button>
      {added.isError ? <ErrorPanel error={added.error} /> : null}
    </form>
  );
}

function GroupCard({ group, data, signsIn }: { group: Group; data: GroupList; signsIn: boolean }) {
  return (
    <Card label={group.name}>
      <div className="space-y-3 p-4">
        <h2 className="font-semibold">{group.name}</h2>
        <ul className="space-y-1">
          {group.members.map((member) => (
            <li key={member.id} className="flex items-center gap-3">
              <span>{member.name}</span>
              {data.administrator && member.id !== data.you ? (
                <Remove
                  group={group.name}
                  person={member.id}
                  name={member.name}
                  signsIn={signsIn}
                />
              ) : null}
            </li>
          ))}
        </ul>
        <Additions group={group} />
        {data.administrator ? <Add group={group} people={data.people} /> : null}
      </div>
    </Card>
  );
}

/** Makes a group. A name the server refuses is answered here, in the server's words. */
function Make() {
  const [name, setName] = useState("");
  const make = useChange(
    (csrf) => makeGroup({ name }, csrf),
    async (client) => {
      setName("");
      await refreshGroups(client);
    },
  );
  return (
    <form
      onSubmit={submitOnce(make.isPending, make.mutate)}
      className="flex flex-wrap items-center gap-2"
    >
      <label htmlFor="group-name" className="font-medium">
        Make a group
      </label>
      <TextBox
        id="group-name"
        required
        maxLength={80}
        autoComplete="off"
        value={name}
        onText={setName}
        width="w-56"
      />
      {make.isError ? <ErrorPanel error={make.error} /> : null}
      <Button type="submit" tone="primary" disabled={make.isPending}>
        Make the group
      </Button>
    </form>
  );
}

/** Hands the organization to another of its people, asked about first: they are its administrator, and the person is not. */
function HandOver({ people }: { people: GroupList["people"] }) {
  const [person, setPerson] = useState("");
  const chosen = people.find((one) => one.id === person);
  const handed = useChange((csrf) => handOver(person, csrf), refreshGroups);
  return (
    <Card label="Hand the organization over">
      <div className="flex flex-wrap items-center gap-2 p-4">
        <label htmlFor="hand-over" className="font-medium">
          Hand the organization to
        </label>
        <PersonSelect id="hand-over" people={people} person={person} onPerson={setPerson} />
        <ChangeDialog
          mutation={handed}
          trigger={<Button disabled={chosen === undefined} />}
          triggerText="Hand over"
          title={`Hand the organization to ${chosen?.name ?? ""}?`}
          keep="Keep it"
          text={`Yes, hand it to ${chosen?.name ?? ""}`}
        >
          {chosen?.name ?? "They"} will be the administrator: they make groups, say who is in them
          and invite people. You will be one of the people and cannot take it back unless they hand
          it to you. Until you have handed it on you cannot delete your account.
        </ChangeDialog>
      </div>
    </Card>
  );
}

/**
 * Leaving the team, asked about first. What the person shared stays with the team under their
 * name; the question says how much, from what the account holds, and how to take it back.
 */
function Leave() {
  const held = useQuery(accountContentsQuery).data;
  const seats = useSeats();
  const left = useChange(
    (csrf) => leaveTeam(csrf),
    // The browser goes on in the organization of its own: everything it knew is asked again.
    (client) => client.invalidateQueries(),
  );
  const stays = (held?.groups ?? []).reduce(
    (sum, group) => ({ facts: sum.facts + group.facts, tasks: sum.tasks + group.tasks }),
    { facts: 0, tasks: 0 },
  );
  return (
    <Card label="Leave this team">
      <div className="flex flex-wrap items-center gap-2 p-4">
        <h2 className="font-semibold">Leave this team</h2>
        <ChangeDialog
          mutation={left}
          trigger={<Button tone="danger" disabled={held === undefined} />}
          triggerText="Leave this team…"
          title="Leave this team?"
          keep="Stay"
          text="Leave the team"
        >
          {count(stays.facts, "fact")} and {count(stays.tasks, "task")} you shared stay with the
          team, under your name. You will not see them in the dashboard or in your agents’ answers
          any more, but you can still download them from Your data. Everything private leaves with
          you. If you delete your account later, the shared facts go too. What you showed the team,
          one fact at a time, stays shown, and after you have left you cannot take it back. If you
          want to take back what you shared or showed, do it first: make those projects private on
          the Projects page, and use “Take it back” on a fact you showed.
          {seats ? " Your seat is free at once for the next person." : null}
        </ChangeDialog>
      </div>
    </Card>
  );
}

/** What the person is called to their organization's other people; the name can be changed here. */
function Name() {
  const { person } = useSession();
  const [typed, setTyped] = useState<string | null>(null);
  const name = typed ?? person ?? "";
  const named = useChange(
    (csrf) => nameMyself({ name }, csrf),
    async (client) => {
      setTyped(null);
      await refreshNames(client);
    },
  );
  return (
    <form
      onSubmit={submitOnce(name.trim() === "" || named.isPending, named.mutate)}
      className="flex flex-wrap items-center gap-2"
    >
      <label htmlFor="your-name" className="font-medium">
        {person === null ? "What name should your teammates see?" : "Your name"}
      </label>
      <TextBox
        id="your-name"
        required
        maxLength={80}
        autoComplete="off"
        value={name}
        onText={setTyped}
        width="w-56"
      />
      <Button type="submit" disabled={name.trim() === "" || name === person || named.isPending}>
        Save the name
      </Button>
      <span className="text-ink-muted">
        What the people of your organization see beside what you share.
      </span>
      {named.isError ? <ErrorPanel brief error={named.error} /> : null}
    </form>
  );
}

/**
 * Where people sign in through a provider, the link that brings a person into this organization.
 * It carries the name teammates will see, which the person gives above, in the one place for it.
 */
function Invite({ data }: { data: GroupList }) {
  const { person } = useSession();
  const link = useChange((csrf, asked: JoinLinkRequest) => makeJoinLink(asked, csrf), refreshNames);
  return (
    <form
      onSubmit={submitOnce(link.isPending || person === null, () => link.mutate({}))}
      className="space-y-2"
    >
      <Button type="submit" disabled={link.isPending || person === null}>
        Make an invitation link
      </Button>
      {person === null ? (
        <span className="ml-2 text-ink-muted">
          First give your name, above, and save it. Then make the link.
        </span>
      ) : null}
      {link.isSuccess ? (
        <>
          <CodeBlock text={link.data.link} label="the invitation link" />
          <p>This link works until {endsWords(link.data.expires_at)}.</p>
          {link.data.note === undefined ? null : (
            <p role="note" className="font-medium">
              {link.data.note}
            </p>
          )}
          {data.groups.some((group) => group.name !== "everyone") ? (
            <p className="text-ink-muted">
              Whoever opens it joins the group <b>everyone</b> only. Add them to another group on
              its card once they have joined.
            </p>
          ) : null}
          <p className="text-ink-muted">
            Send it to the person yourself. It works once, for the person who opens it and signs in.
            Whoever runs this service has to have invited them to it first.
          </p>
        </>
      ) : null}
      {link.isError ? <ErrorPanel brief error={link.error} /> : null}
    </form>
  );
}

function Listed({ data }: { data: GroupList }) {
  const capabilities = useQuery(capabilitiesQuery).data?.dashboard;
  const others = data.people.filter((one) => one.id !== data.you);
  const signsIn = capabilities !== undefined && !capabilities.key_form;
  return (
    <div className="space-y-4">
      {signsIn ? <Name /> : null}
      {data.groups.length === 0 ? (
        <Empty
          sentence={
            <>
              You are the only person here, so everything is private to you.{" "}
              {signsIn ? (
                "To add someone, make an invitation link below."
              ) : (
                <Said text={capabilities?.add_person ?? ""} />
              )}
            </>
          }
        />
      ) : (
        <>
          <p className="text-ink-muted">{ADMINISTRATOR_CAN}</p>
          {data.groups.map((group) => (
            <GroupCard key={group.name} group={group} data={data} signsIn={signsIn} />
          ))}
        </>
      )}
      {data.administrator ? (
        <div className="space-y-4">
          <Make />
          {signsIn ? <Invite data={data} /> : null}
          {others.length === 0 ? null : <HandOver people={others} />}
        </div>
      ) : signsIn ? (
        <Leave />
      ) : null}
    </div>
  );
}

export function GroupsPage() {
  const groups = useQuery(groupsQuery);
  return (
    <Page
      title="Groups"
      lead="The people a project can be shared with. Each project is shared with one group, or kept private."
    >
      <QueryState query={groups} what="your groups">
        {(data) => <Listed data={data} />}
      </QueryState>
    </Page>
  );
}
