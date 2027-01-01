/**
 * Teams you left: what the person wrote in a team they are no longer in, where the team's people
 * can still read it, by project. They read it here and delete any one of it, or all of a project's.
 * Nothing the team's other people wrote is shown, and no colleague is named.
 */
import type { LeftTeamForget, LeftTeamForgotten, LeftTeams } from "@uketsugi/contracts";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { accountContentsQuery } from "../api.ts";
import { forgetInLeftTeam, leftTeamsQuery, refreshLeftTeams } from "../api-team.ts";
import { ChangeDialog } from "../dialog.tsx";
import { Page, useChange } from "../shell.tsx";
import { dayOf } from "../time.ts";
import { Button, Card, count, Empty, QueryState } from "../ui.tsx";

type Team = LeftTeams["teams"][number];
type Project = Team["projects"][number];

/** What a deletion does not take, said before it: a task the team's work holds stays. */
const STAYS =
  "A task that somebody else has written a note on, claimed or closed stays with the team’s work.";

/** One deletion, asked about first. */
function Forget({
  what,
  label,
  title,
  of,
  children,
}: {
  what: LeftTeamForget;
  label: string;
  title: string;
  of: string;
  children: string;
}) {
  const forgotten = useChange<void, LeftTeamForgotten>(
    (csrf) => forgetInLeftTeam(what, csrf),
    refreshLeftTeams,
  );
  return (
    <ChangeDialog
      mutation={forgotten}
      trigger={<Button size="sm" tone="danger" aria-label={`${label} ${of}…`} />}
      triggerText={label}
      title={title}
      keep="Keep it"
      text={label}
    >
      {children}
    </ChangeDialog>
  );
}

function Row({ children, action }: { children: React.ReactNode; action: React.ReactNode }) {
  return (
    <li className="flex items-start justify-between gap-3 border-t border-line py-2 first:border-t-0">
      <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
      {action}
    </li>
  );
}

type Where = { team: string; project: string };

/** A kind of what they wrote in a project, one row each with its own deletion. */
function Rows({
  title,
  there,
  kind,
  noun,
  after,
  rows,
}: {
  title: string;
  there: Where;
  kind: "fact" | "task" | "note";
  noun: string;
  /** What the deletion does, said before it is made. */
  after: string;
  rows: { id: string; shown: React.ReactNode }[];
}) {
  if (rows.length === 0) return null;
  return (
    <div className="space-y-1">
      <h4 className="font-medium">{title}</h4>
      <ul>
        {rows.map((row) => (
          <Row
            key={row.id}
            action={
              <Forget
                what={{ ...there, kind, id: row.id }}
                label="Delete"
                of={`this ${noun}`}
                title={`Delete this ${noun}?`}
              >
                {`${after} This cannot be undone.`}
              </Forget>
            }
          >
            {row.shown}
          </Row>
        ))}
      </ul>
    </div>
  );
}

function ProjectCard({ team, project }: { team: string; project: Project }) {
  const there = { team, project: project.project };
  const { facts, tasks, notes } = project;
  return (
    <Card label={project.project}>
      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-mono font-semibold break-all">{project.project}</h3>
          <Forget
            what={there}
            label="Delete all of it"
            of={project.project}
            title="Delete all you wrote in this project?"
          >
            {`This deletes ${count(facts.length, "fact")}, ${count(tasks.length, "task")} and ${count(notes.length, "note")} of yours here, and the team no longer reads them. ${STAYS} This cannot be undone.`}
          </Forget>
        </div>
        <Rows
          title="Facts"
          there={there}
          kind="fact"
          noun="fact"
          after="The team no longer reads it, and a fact that rests on it is marked for another look."
          rows={facts.map((fact) => ({ id: fact.id, shown: fact.claim }))}
        />
        <Rows
          title="Tasks"
          there={there}
          kind="task"
          noun="task"
          after={`The team no longer sees it. ${STAYS}`}
          rows={tasks.map((task) => ({
            id: task.id,
            shown: task.title,
          }))}
        />
        <Rows
          title="Notes you wrote on tasks"
          there={there}
          kind="note"
          noun="note"
          after="The team no longer reads it."
          rows={notes.map((note) => ({ id: note.id, shown: note.text }))}
        />
      </div>
    </Card>
  );
}

function TeamCard({ team }: { team: Team }) {
  return (
    <section className="space-y-3">
      <h2 className="font-semibold">A team you left on {dayOf(team.left_at)}</h2>
      {team.projects.map((project) => (
        <ProjectCard key={project.project} team={team.team} project={project} />
      ))}
    </section>
  );
}

export function LeftTeamsPage() {
  const left = useQuery(leftTeamsQuery);
  return (
    <Page
      title="Teams you left"
      lead="What you wrote in a team you are no longer in, and its people can still read. It is yours to delete."
    >
      <QueryState query={left} what="what you wrote">
        {({ teams }) =>
          teams.length === 0 ? (
            <Card>
              <Empty sentence="You have nothing left in a team you are no longer in." />
            </Card>
          ) : (
            teams.map((team) => <TeamCard key={team.team} team={team} />)
          )
        }
      </QueryState>
    </Page>
  );
}

/** Where the person who has left a team is told that what they wrote there is theirs to delete; nothing where they have left none. */
export function LeftTeamsLink({ lead }: { lead: string }) {
  const held = useQuery(accountContentsQuery).data;
  const wrote = (held?.left_teams ?? []).reduce((sum, team) => sum + team.facts + team.tasks, 0);
  if (wrote === 0) return null;
  return (
    <p>
      {lead}{" "}
      <Link to="/left-teams" className="underline">
        Teams you left
      </Link>
    </p>
  );
}
