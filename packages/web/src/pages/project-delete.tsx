/** Deleting a project: what goes, read when the question is opened, and what does not. */
import type { ApiProject } from "@uketsugi/contracts";
import { useQuery, type QueryClient } from "@tanstack/react-query";
import { accountContentsQuery, deleteProject, projectContentsQuery, refreshFacts } from "../api.ts";
import { ChangeDialog } from "../dialog.tsx";
import { useChange } from "../shell.tsx";
import { Button, count, QueryState } from "../ui.tsx";

/** What deleting the project takes, read when the question is opened, and what of other people's stays. */
function Contents({ project }: { project: string }) {
  const contents = useQuery(projectContentsQuery(project));
  return (
    <QueryState query={contents} what="what the project holds">
      {(held) => (
        <span className="mt-2 block">
          This deletes {count(held.facts, "fact")}, {count(held.tasks, "task")} and{" "}
          {count(held.sessions, "session")} of yours here, with the notes the sessions left, and
          what the server’s log holds of them.
          {held.others_facts + held.others_tasks === 0
            ? ""
            : ` ${count(held.others_facts, "fact")} and ${count(held.others_tasks, "task")} of other people’s stay.`}
        </span>
      )}
    </QueryState>
  );
}

/**
 * What deleting a project does not take: what the person shared with a team they have left stays
 * there under their name, and only deleting the account takes it away.
 */
function StaysWithTeams() {
  const held = useQuery(accountContentsQuery).data;
  const facts = held?.left_teams.reduce((sum, team) => sum + team.facts, 0) ?? 0;
  const tasks = held?.left_teams.reduce((sum, team) => sum + team.tasks, 0) ?? 0;
  if (facts + tasks === 0) return null;
  return (
    <span className="mt-2 block font-medium">
      This does not delete {count(facts, "fact")} and {count(tasks, "task")} you shared with a team
      you have left: they stay with that team, under your name, until you delete them on the Teams
      you left page or delete your account.
    </span>
  );
}

/** What a delete or a join of a project changes: the facts, the tasks and the list itself. */
export const everythingChanged = (kept: QueryClient) =>
  Promise.all([refreshFacts(kept), kept.invalidateQueries({ queryKey: ["tasks"] })]);

/** Deletes everything of the person's in one project, asked about first and shown what goes. */
export function Delete({ project }: { project: ApiProject }) {
  const deleted = useChange((csrf) => deleteProject(project.key, csrf), everythingChanged);
  return (
    <ChangeDialog
      mutation={deleted}
      trigger={<Button size="sm" tone="danger" aria-label={`Delete ${project.key}…`} />}
      triggerText="Delete…"
      title="Delete this project?"
      keep="Keep the project"
      text="Delete the project"
    >
      <span className="block font-mono break-all">{project.key}</span>
      <Contents project={project.key} />
      <StaysWithTeams />
      <span className="mt-2 block">
        This cannot be undone. A copy can stay behind in the database’s own files and in a backup,
        which Uketsugi does not remove. An agent that works here again starts the project afresh.
      </span>
    </ChangeDialog>
  );
}
