/**
 * Projects: the projects the person's agents work in, and who sees what the person publishes in
 * each. On a server with other people the person chooses here, per project, to share it or keep
 * it private, and can change their mind. Nobody else makes the choice, and no agent can. Below
 * the list a person makes a named project, for work that no origin remote names. A person also
 * deletes a project of theirs here, after being shown what goes, and joins one into another, for
 * a repository that was renamed or moved, so that its memory is found under the new name.
 */
import {
  EVERYONE_WORDS,
  type ApiProject,
  type ProjectChoice,
  type ProjectChoiceRequest,
} from "@uketsugi/contracts";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useTable } from "@tanstack/react-table";
import { Input } from "@base-ui/react/input";
import { createContext, use, useState } from "react";
import {
  capabilitiesQuery,
  chooseTreatment,
  deleteProject,
  groupsQuery,
  joinProject,
  projectContentsQuery,
  projectsQuery,
  refreshFacts,
} from "../api.ts";
import { Page, useChange, useSession } from "../shell.tsx";
import { columnsFor, DataTable, features } from "../table.tsx";
import { Button, Card, count, Empty, ErrorPanel, Said, Mark, QueryState, SEEN_BY } from "../ui.tsx";
import { ChangeDialog, ConfirmDialog } from "../dialog.tsx";
import { NamedProjects } from "./named-project.tsx";

type Treatment = ProjectChoiceRequest["treatment"];

/** Who a group is, as a sentence says it: `everyone` is every person of the organization. */
const withWhom = (group: string | undefined): string =>
  group === undefined || group === "everyone" ? EVERYONE_WORDS : `the group ${group}`;

/** What each choice does, said before it is made. */
const ASK: Record<Treatment, { title: string; body: (group?: string) => string; confirm: string }> =
  {
    shared: {
      title: "Share this project?",
      body: (group) =>
        `Your facts here with a citation that can be looked up, and your tasks that are not steps of a plan, become visible to ${withWhom(group)}, under your name. That includes the ones you have already published. A fact stays yours alone while it has no such citation, while a duplicate merged into it has none, or while it cites a fact of yours that others cannot see; open the fact and it says which. What you told your agents stays private, even here. To show one of those facts, open it and choose to show it. You can take it back.`,
      confirm: "Share the project",
    },
    private: {
      title: "Keep this project private?",
      body: () =>
        "What you published here goes back to being yours alone: your facts and tasks leave everyone else's view, and other people's confirmations of them are dropped. What you wrote on other people's shared facts and tasks (a confirmation, a note, a claim) stays with them. What other people already read cannot be recalled.",
      confirm: "Keep it private",
    },
  };

/** How a row makes a choice, whether choices can be made here, and the choice being made now. */
const Choosing = createContext<{
  sharing: boolean;
  /** The groups the person may share with; one, `everyone`, on a server that has made no other. */
  groups: string[];
  pending: boolean;
  choose: (choice: ProjectChoiceRequest) => void;
}>({ sharing: false, groups: [], pending: false, choose: () => undefined });

/**
 * A choice that moves what the person published: asked before it is made. A share names its group
 * when the person has others than `everyone` to choose from.
 */
function AskFirst({
  project,
  to,
  group,
  named = false,
}: {
  project: ApiProject;
  to: Treatment;
  group?: string;
  named?: boolean;
}) {
  const { choose, pending } = use(Choosing);
  const [open, setOpen] = useState(false);
  const ask = ASK[to];
  const label = to === "shared" ? (named ? `Share with ${group}` : "Share") : "Keep private";
  const confirm = () => {
    setOpen(false);
    choose({ project: project.key, treatment: to, ...(group === undefined ? {} : { group }) });
  };
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={setOpen}
      trigger={<Button size="sm" disabled={pending} aria-label={`${label} ${project.key}…`} />}
      triggerText={`${label}…`}
      title={ask.title}
      keep="Leave it as it is"
      change={{ text: ask.confirm, tone: "primary", onClick: confirm }}
    >
      <span className="block font-mono break-all">{project.key}</span>
      <span className="mt-2 block">{ask.body(group)}</span>
    </ConfirmDialog>
  );
}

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

/** What a delete or a join of a project changes: the facts, the tasks and the list itself. */
const everythingChanged = (kept: QueryClient) =>
  Promise.all([refreshFacts(kept), kept.invalidateQueries({ queryKey: ["tasks"] })]);

/** Deletes everything of the person's in one project, asked about first and shown what goes. */
function Delete({ project }: { project: ApiProject }) {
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
      <span className="mt-2 block">
        This cannot be undone. A copy can stay behind in the database’s own files and in a backup,
        which Uketsugi does not remove. An agent that works here again starts the project afresh.
      </span>
    </ChangeDialog>
  );
}

/** Joins the project into another the person names, asked about first: what moves, and that it stays. */
function Join({ project }: { project: ApiProject }) {
  const [into, setInto] = useState("");
  const joined = useChange(
    (csrf) => joinProject({ from: project.key, into: into.trim() }, csrf),
    everythingChanged,
  );
  return (
    <ChangeDialog
      mutation={joined}
      trigger={<Button size="sm" aria-label={`Join ${project.key} into another project…`} />}
      triggerText="Join…"
      title="Join this project into another?"
      keep="Leave it as it is"
      text="Join the project"
    >
      <span className="block font-mono break-all">{project.key}</span>
      <span className="mt-2 block">
        Everything of yours here (facts, tasks and sessions) moves to the project you name, and{" "}
        {project.key} becomes another name for it, so an agent that still names it lands there. Use
        it when a repository was renamed or moved, or a folder was pushed for the first time. If
        both projects hold the same fact, you will have it twice: a join does not merge them. A join
        cannot be undone.
      </span>
      <label htmlFor={`join-${project.key}`} className="mt-2 block font-medium">
        Join it into
      </label>
      <Input
        id={`join-${project.key}`}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        placeholder="github.com/owner/new-name"
        value={into}
        onChange={(event) => setInto(event.target.value)}
        className="mt-1 h-8 w-full rounded-md border border-line-strong bg-surface px-3 font-mono"
      />
    </ChangeDialog>
  );
}

function TreatmentCell({ project }: { project: ApiProject }) {
  const { treatment } = project;
  const shown = project.group === undefined ? treatment : `${treatment} with ${project.group}`;
  return (
    <Mark look={SEEN_BY[treatment]}>{project.chosen ? shown : `${shown} · not chosen yet`}</Mark>
  );
}

function ChoiceCell({ project }: { project: ApiProject }) {
  const { sharing, pending, choose, groups } = use(Choosing);
  if (!sharing) return null;
  if (project.kind !== "repository") return <span className="text-ink-muted">yours alone</span>;
  if (project.treatment === "shared") return <AskFirst project={project} to="private" />;
  return (
    <span className="flex flex-wrap gap-2">
      {groups.length > 1 ? (
        groups.map((group) => (
          <AskFirst key={group} project={project} to="shared" group={group} named />
        ))
      ) : (
        <AskFirst project={project} to="shared" />
      )}
      {project.chosen ? null : (
        <Button
          size="sm"
          disabled={pending}
          aria-label={`Keep ${project.key} private`}
          onClick={() => choose({ project: project.key, treatment: "private" })}
        >
          Keep private
        </Button>
      )}
    </span>
  );
}

/** The keys the person joined into a project, which an agent that still names one reaches it by. */
function OtherNames({ names }: { names: string[] }) {
  if (names.length === 0) return null;
  return (
    <span className="block text-ink-muted">
      Also called <span className="font-mono">{names.join(", ")}</span>
    </span>
  );
}

/** A folder's key, `file://<machine>/<path>`, as its machine and its path. */
function Name({ project }: { project: ApiProject }) {
  if (project.kind === "path") {
    const folder = project.key.slice("file://".length);
    const at = folder.indexOf("/");
    return (
      <span className="flex flex-col break-all">
        <span className="text-ink-muted">{folder.slice(0, at)}</span>
        <span className="font-mono">{folder.slice(at)}</span>
        <OtherNames names={project.names} />
      </span>
    );
  }
  return (
    <span className="break-all">
      {project.name === null ? project.key : `${project.name} (${project.key})`}
      <OtherNames names={project.names} />
    </span>
  );
}

const column = columnsFor<ApiProject>();

const columns = column.columns([
  column.display({
    id: "project",
    header: "Project",
    cell: ({ row }) => <Name project={row.original} />,
  }),
  column.accessor("facts", { header: "Facts you can see" }),
  column.display({
    id: "treatment",
    header: "Treated as",
    cell: ({ row }) => <TreatmentCell project={row.original} />,
  }),
  column.display({
    id: "choice",
    header: "Change",
    cell: ({ row }) => <ChoiceCell project={row.original} />,
  }),
  column.display({
    id: "join",
    header: "Join",
    cell: ({ row }) => <Join project={row.original} />,
  }),
  column.display({
    id: "delete",
    header: "Delete",
    cell: ({ row }) => <Delete project={row.original} />,
  }),
]);

/** What a choice did, in a sentence. */
function outcome({ project, treatment, group, moved }: ProjectChoice): string {
  const what = `${count(moved.facts, "fact")} and ${count(moved.tasks, "task")}`;
  return treatment === "shared"
    ? `${project} is shared: ${what} of yours became visible to ${withWhom(group)}.`
    : `${project} is private: ${what} of yours went back to being yours alone.`;
}

function Listed({ projects }: { projects: ApiProject[] }) {
  const table = useTable({ features, columns, data: projects });
  if (projects.length === 0) {
    return <Empty sentence="No agent of yours has worked in a project yet" />;
  }
  return <DataTable table={table} caption="Your projects and how each is treated" />;
}

const NONE: ApiProject[] = [];

export function ProjectsPage() {
  const { csrf } = useSession();
  const client = useQueryClient();
  const projects = useQuery(projectsQuery);
  const groups = useQuery(groupsQuery);
  const capabilities = useQuery(capabilitiesQuery).data;
  const choice = useMutation({
    mutationFn: (made: ProjectChoiceRequest) => chooseTreatment(made, csrf),
    onSuccess: () => refreshFacts(client),
  });
  const sharing = projects.data?.sharing === true;
  const mine = (groups.data?.groups ?? []).filter((group) => group.mine).map((group) => group.name);
  return (
    <Page
      title="Projects"
      lead="The projects your agents work in, and who sees what you publish in each."
    >
      <p>
        {sharing ? (
          `A project is private until you share it. Sharing shows ${mine.length > 1 ? "the group you choose" : EVERYONE_WORDS} your facts there with a citation that can be looked up, and your tasks that are not steps of a plan. Everything else stays yours, and a fact that stays private says why when you open it. Whoever operates this server can read all of it.`
        ) : (
          <>
            You are the only person here, so everything is private to you.{" "}
            <Said text={capabilities?.dashboard.add_person ?? ""} />
          </>
        )}
      </p>
      <p role="status">{choice.isSuccess ? outcome(choice.data) : ""}</p>
      {choice.isError ? <ErrorPanel error={choice.error} /> : null}
      <Card label="Your projects">
        <QueryState query={projects} what="your projects" inset="p-4">
          {(data) => (
            <Choosing
              value={{ sharing, groups: mine, pending: choice.isPending, choose: choice.mutate }}
            >
              <Listed projects={data.projects} />
            </Choosing>
          )}
        </QueryState>
      </Card>
      <NamedProjects projects={projects.data?.projects ?? NONE} />
    </Page>
  );
}
