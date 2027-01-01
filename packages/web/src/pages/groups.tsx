/**
 * Groups: the people of the organization a project can be shared with. Everyone is in `everyone`.
 * The person who made the organization makes other groups, says who is in them and, where people
 * sign in through a provider, makes the link that invites a person, and can hand the organization
 * to another of its people; everyone else sees the groups they are in and who is in them and,
 * where people sign in through a provider, can leave the team.
 */
import {
  EVERYONE,
  harnessesSignIn,
  type GroupList,
  type JoinLinkRequest,
} from "@uketsugi/contracts";
import { useQuery, type QueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  accountContentsQuery,
  billingQuery,
  capabilitiesQuery,
  groupsQuery,
  sessionQuery,
  somebodyElse,
} from "../api.ts";
import {
  addToGroup,
  handOver,
  leaveTeam,
  makeGroup,
  makeJoinLink,
  nameMyself,
} from "../api-team.ts";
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
import { LeaveGroup, refreshGroups, Remove, useSeats } from "./group-removal.tsx";

type Group = GroupList["groups"][number];

/** What a change of name reaches: the top bar, every list of people and the names beside what is shared. */
const refreshNames = (client: QueryClient) =>
  Promise.all([
    refreshGroups(client),
    client.invalidateQueries({ queryKey: sessionQuery.queryKey }),
  ]);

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
        {group.mine && group.name !== EVERYONE ? (
          <LeaveGroup
            group={group.name}
            administrator={data.administrator}
            alone={group.members.length <= 1}
          />
        ) : null}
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
  const handed = useChange(
    (csrf) => handOver(person, csrf),
    // Who administers changes what the Plan page says of whose card pays.
    (client) =>
      Promise.all([
        refreshGroups(client),
        client.invalidateQueries({ queryKey: billingQuery.queryKey }),
      ]),
  );
  // What the edition says of what is theirs at its payment provider, where it sells plans: the open edition knows no plan.
  const seats = useSeats();
  const billing = useQuery({ ...billingQuery, enabled: seats }).data;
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
          <p>
            {chosen?.name ?? "They"} will be the administrator: they make groups, say who is in them
            and invite people. You will be one of the people and cannot take it back unless they
            hand it to you. Until you have handed it on you cannot delete your account.
          </p>
          {(billing?.hand_over?.split("\n") ?? []).map((words) => (
            <p key={words} className="mt-2">
              {words}
            </p>
          ))}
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
    // The browser goes on in the organization of its own: nothing it knew of this one is kept.
    somebodyElse,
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
          team, under your name. You will not see them in your lists or in your agents’ answers any
          more. You can still read them on a page called Teams you left, delete any of them there,
          or all of a project’s, and download them from Your data. Everything private leaves with
          you. What you showed the team, one fact at a time, stays shown until you delete it there,
          and after you have left the button to take it back is gone. If you would rather take back
          what you shared or showed first, make those projects private on the Projects page, and use
          “Take it back” on a fact you showed.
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
          {data.groups.some((group) => group.name !== EVERYONE) ? (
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
  const signsIn = capabilities !== undefined && harnessesSignIn(capabilities);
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
      ) : (
        <>
          <p className="text-ink-muted">
            Only the organization’s administrator makes groups and says who is in them.
          </p>
          {signsIn ? <Leave /> : null}
        </>
      )}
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
