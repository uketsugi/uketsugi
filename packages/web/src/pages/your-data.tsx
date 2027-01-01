/**
 * Your data: what the person can take away, how long each kind of record is kept, and, where the
 * edition lets them, deleting the account with all of it. The deletion says first what goes, what
 * the people in each group lose, and what stays.
 */
import {
  AFTER_DELETION,
  DELETE_ACCOUNT_WORDS,
  harnessesSignIn,
  retentionFor,
  type AccountContents,
  type BillingPage,
  type CapabilityDescriptor,
} from "@uketsugi/contracts";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  accountContentsQuery,
  accountDeletedQuery,
  billingQuery,
  capabilitiesQuery,
  deleteAccount,
  groupsQuery,
  somebodyElse,
} from "../api.ts";
import { Page, useChange } from "../shell.tsx";
import { Button, Card, count, QueryState, TextBox } from "../ui.tsx";
import { ChangeDialog } from "../dialog.tsx";
import { dayOf } from "../time.ts";
import { LeftTeamsLink } from "./left-teams.tsx";

const DOWNLOAD = "inline-block rounded-md border border-line-strong px-3 py-1.5 hover:bg-sunken";

function Download() {
  return (
    <Card label="Take your data with you">
      <div className="space-y-3 p-4">
        <h2 className="font-semibold">Take your data with you</h2>
        <p className="text-ink-muted">
          Everything you wrote, in every project and group: your facts, tasks, the notes your agents
          left, and your projects. Not what other people wrote.
        </p>
        <p className="space-x-3">
          <a className={DOWNLOAD} href="/api/export/mine" download>
            Download as JSON
          </a>
          <a className={DOWNLOAD} href="/api/export/mine?format=markdown" download>
            Download as Markdown
          </a>
        </p>
      </div>
    </Card>
  );
}

/** What stays of a team left, said plainly: a count of nothing is not said, and nothing at all says so. */
function Shared({ team }: { team: AccountContents["left_teams"][number] }) {
  const parts = [
    team.facts > 0 ? count(team.facts, "fact") : null,
    team.tasks > 0 ? count(team.tasks, "task") : null,
  ].filter((part) => part !== null);
  if (parts.length === 0) return <>You had shared nothing there.</>;
  const single = parts.length === 1 && team.facts + team.tasks === 1;
  return (
    <>
      {parts.join(" and ")} you shared {single ? "is" : "are"} still there, under your name. The
      downloads above include them, and deleting your account deletes them.
    </>
  );
}

/** Where the person has left a team: what they shared there is still under their name. */
function LeftTeams() {
  const held = useQuery(accountContentsQuery).data;
  if (held === undefined || held.left_teams.length === 0) return null;
  return (
    <Card label="Teams you are no longer in">
      <div className="space-y-3 p-4">
        <h2 className="font-semibold">Teams you are no longer in</h2>
        {held.left_teams.map((team, n) => (
          <p key={`${team.left_at}-${n}`}>
            You are no longer in a team, since {dayOf(team.left_at)}. <Shared team={team} />
          </p>
        ))}
        <LeftTeamsLink lead="Read and delete what you wrote there on" />
      </div>
    </Card>
  );
}

function Retention({ data }: { data: CapabilityDescriptor["data"] }) {
  return (
    <Card label="How long it is kept">
      <div className="space-y-3 p-4">
        <h2 className="font-semibold">How long it is kept</h2>
        <dl className="space-y-2">
          {[...retentionFor(data.leave_group), ...(data.also_kept ?? [])].map((row) => (
            <div key={row.what}>
              <dt className="font-medium">{row.what}</dt>
              <dd className="text-ink-muted">{row.kept}</dd>
            </div>
          ))}
          <div>
            <dt className="font-medium">Backups</dt>
            <dd className="text-ink-muted">{data.backups}</dd>
          </div>
        </dl>
      </div>
    </Card>
  );
}

const NO_ACCOUNT = "This server has no account to delete.";
const RUNNER = `Delete a project on the Projects page to delete your facts, tasks and sessions in it. The page “Your data” in the docs says how to have everything of yours gone, whether you are alone on the server or one of several.`;
const INVITED = `Delete a project on the Projects page to delete your facts, tasks and sessions in it. Then ask whoever runs this server to remove you: they run \`ukt remove\` with your name, which ends your credentials. What you shared and had not deleted stays under your name, and what was private to you stays where nobody reaches it.`;

/**
 * On a server that has no account to delete: what a person can do instead. Whoever runs the server
 * is sent to the docs; somebody invited is told whom to ask and what that person does. Where the
 * page cannot tell which of the two it is talking to, one text says both.
 */
function NoDeletion() {
  const administrator = useQuery(groupsQuery).data?.administrator;
  const words =
    administrator === true
      ? RUNNER
      : administrator === false
        ? INVITED
        : `${INVITED} If you run this server, the page “Your data” in the docs says how to have everything of yours gone.`;
  return (
    <Card label="Having it deleted">
      <div className="space-y-3 p-4">
        <h2 className="font-semibold">Having it deleted</h2>
        <p>
          {NO_ACCOUNT} {words}
        </p>
      </div>
    </Card>
  );
}

/** What deleting the account takes, group by group, and what stays. */
function Taken({ held }: { held: AccountContents }) {
  return (
    <div className="space-y-2">
      <p>
        This deletes {count(held.facts, "fact")}, {count(held.tasks, "task")},{" "}
        {count(held.sessions, "session")} and {count(held.task_notes, "note")} on tasks of yours,
        with the notes the sessions left, and your {count(held.confirmations, "confirmation")} of
        other people’s facts.
      </p>
      {held.groups.map((group) => (
        <p key={group.name}>
          In the group {group.name}, {count(group.facts, "fact")} and {count(group.tasks, "task")}{" "}
          of yours stop being readable by the {count(group.other_members, "other member")} there.
        </p>
      ))}
      <p>
        {count(held.others_facts, "fact")} and {count(held.others_tasks, "task")} of other people’s
        in the same projects stay.
      </p>
      {AFTER_DELETION.map((line) => (
        <p key={line}>{line}</p>
      ))}
    </div>
  );
}

/**
 * What deleting the account does to what the person pays, said before they decide, or nothing
 * where they pay for nothing: a plan of their own ends with the account, and so does the
 * organization's where they are the only person in it. Nothing of the paid month is given back
 * (the terms give no refund for a period that has begun).
 */
function PaidPlans({ billing }: { billing: BillingPage | undefined }) {
  if (billing === undefined) return null;
  const rows = [billing.subscription, billing.other_subscription];
  const own = rows.find((row) => row?.held_by === "person");
  const team = rows.find((row) => row?.held_by === "organization");
  const teamEnds = billing.people === 1 ? team : null;
  if (!own && !teamEnds) return null;
  const ending = [
    own ? `Your ${own.name} plan` : null,
    teamEnds ? `Your organization’s ${teamEnds.name} plan` : null,
  ]
    .filter((text) => text !== null)
    .join(" and ");
  return (
    <p>
      {ending} ends with the account: the payment provider is asked to end it at once, and it is
      ended within minutes, after which you are not charged again. Nothing is given back for the
      part of the month you have paid for: the payment provider deletes your customer record, and
      our terms give no refund for a period that has begun.
    </p>
  );
}

/**
 * What the edition says of each team that goes on without the person and whose plan their card
 * pays for, before they decide: one paragraph each, in its own words. Nothing where it has none.
 */
function Leaving({ billing }: { billing: BillingPage | undefined }) {
  return (
    <>
      {(billing?.leaving ?? []).map((words, n) => (
        <p key={n}>{words}</p>
      ))}
    </>
  );
}

function Delete({ pays }: { pays: boolean }) {
  const billing = useQuery({ ...billingQuery, enabled: pays }).data;
  const [typed, setTyped] = useState("");
  const gone = useChange(
    (csrf) => deleteAccount(typed.trim(), csrf),
    (client) => {
      client.setQueryData(accountDeletedQuery.queryKey, true);
      return somebodyElse(client);
    },
  );
  const contents = useQuery(accountContentsQuery);
  return (
    <Card label="Delete your account">
      <div className="space-y-3 p-4">
        <h2 className="font-semibold">Delete your account</h2>
        <QueryState query={contents} what="what the account holds">
          {(held) =>
            held.blocked === null ? (
              <>
                <Taken held={held} />
                <label className="block space-y-1">
                  <span>
                    Type <strong>{DELETE_ACCOUNT_WORDS}</strong> to delete the account.
                  </span>
                  <TextBox
                    width="w-72"
                    value={typed}
                    onText={setTyped}
                    aria-label="The words that delete the account"
                  />
                </label>
                <ChangeDialog
                  mutation={gone}
                  trigger={
                    <Button tone="danger" disabled={typed.trim() !== DELETE_ACCOUNT_WORDS} />
                  }
                  triggerText="Delete my account…"
                  title="Delete your account?"
                  keep="Keep my account"
                  text="Delete my account and everything in it"
                >
                  <PaidPlans billing={billing} />
                  <Leaving billing={billing} />
                  <p>
                    This cannot be undone. You will be signed out, and the account cannot be opened
                    again.
                  </p>
                </ChangeDialog>
              </>
            ) : (
              <p className="text-ink-muted">{held.blocked}</p>
            )
          }
        </QueryState>
      </div>
    </Card>
  );
}

export function YourDataPage() {
  const capabilities = useQuery(capabilitiesQuery).data;
  const data = capabilities?.data;
  const deletes = data?.delete_account === true;
  const signsIn = capabilities !== undefined && harnessesSignIn(capabilities.dashboard);
  return (
    <Page
      title="Your data"
      lead={
        deletes
          ? "What you can take with you, how long each kind of record is kept, and how to have it all deleted."
          : "What you can take with you, how long each kind of record is kept, and what you can delete here."
      }
    >
      <div className="space-y-4">
        <Download />
        {signsIn ? <LeftTeams /> : null}
        {data === undefined ? null : <Retention data={data} />}
        {data === undefined ? null : deletes ? (
          <Delete pays={capabilities?.features.billing === true} />
        ) : (
          <NoDeletion />
        )}
      </div>
    </Page>
  );
}
