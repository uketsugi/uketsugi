/**
 * Projects: the projects the person's agents work in, and who sees what the person publishes in
 * each. On a server with other people the person chooses here, per project, to share it or keep
 * it private, and can change their mind. Nobody else makes the choice, and no agent can. Below
 * the list a person makes a named project, for work that no origin remote names. A person also
 * deletes a project of theirs here, after being shown what goes, and joins one into another, for
 * a repository that was renamed or moved, so that its memory is found under the new name.
 */
import {
  EVERYONE,
  EVERYONE_WORDS,
  sharedWithWords,
  type ApiProject,
  type ProjectChoice,
  type ProjectChoiceRequest,
} from "@uketsugi/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTable } from "@tanstack/react-table";
import { Input } from "@base-ui/react/input";
import { Link } from "@tanstack/react-router";
import { createContext, Fragment, use, useState } from "react";
import {
  capabilitiesQuery,
  chooseTreatment,
  groupsQuery,
  joinProject,
  projectsQuery,
  refreshFacts,
} from "../api.ts";
import { Page, useChange, useSession } from "../shell.tsx";
import { columnsFor, DataTable, features } from "../table.tsx";
import {
  Button,
  Card,
  count,
  Key,
  Empty,
  ErrorPanel,
  Said,
  Mark,
  QueryState,
  SEEN_BY,
} from "../ui.tsx";
import { ChangeDialog, ConfirmDialog } from "../dialog.tsx";
import { NamedProjects } from "./named-project.tsx";
import { LeftTeamsLink } from "./left-teams.tsx";
import { Delete, Deleted, everythingChanged } from "./project-delete.tsx";
import { STAYS_ALONE } from "./held-back.ts";
import { audienceNote, namesGroup, sameFolderOn } from "./project-audience.ts";

type Treatment = ProjectChoiceRequest["treatment"];

/** What sharing does not do, said on a project that is shared, where the dialog that said it is long gone. */
const TOLD_STAYS =
  "What you told your agents stays yours until you show it, one fact at a time or several at once.";

/** What each choice does, said before it is made. */
const ASK: Record<Treatment, { title: string; body: (group?: string) => string; confirm: string }> =
  {
    shared: {
      title: "Share this project?",
      body: (group) =>
        `Your facts here with a citation that can be looked up, and your tasks that are not steps of a plan, become visible to ${sharedWithWords(group)}, under your name. That includes the ones you have already published. ${STAYS_ALONE} You can take it back.`,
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
  /** Who does not see a project shared with the group, when somebody does not. */
  audience: (group: string | undefined) => string | null;
  /** The machines that hold this folder under another name. */
  twins: (project: ApiProject) => string[];
  /** The group that owns the project with this key, when a group does. */
  ownerOf: (key: string) => string | undefined;
  pending: boolean;
  choose: (choice: ProjectChoiceRequest) => void;
}>({
  sharing: false,
  groups: [],
  audience: () => null,
  twins: () => [],
  ownerOf: () => undefined,
  pending: false,
  choose: () => undefined,
});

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
  const { choose, pending, audience } = use(Choosing);
  const [open, setOpen] = useState(false);
  const ask = ASK[to];
  const note = to === "shared" ? audience(group ?? project.group) : null;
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
      <KeyLine text={project.key} />
      <span className="mt-2 block">{ask.body(group)}</span>
      {note === null ? null : <span className="mt-2 block font-medium">{note}</span>}
    </ConfirmDialog>
  );
}

/** The key a dialog is about, on a line of its own. */
const KeyLine = ({ text }: { text: string }) => (
  <span className="block">
    <Key text={text} />
  </span>
);

/** Joins the project into another the person names, asked about first: what moves, and that it stays. */
function Join({ project }: { project: ApiProject }) {
  if (project.left_group !== undefined) return null;
  const [into, setInto] = useState("");
  const { ownerOf } = use(Choosing);
  const group = ownerOf(into.trim());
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
      <KeyLine text={project.key} />
      <span className="mt-2 block">
        Everything of yours here moves to the project you name: facts, tasks and sessions, and facts
        restated here from other folders. <Key text={project.key} /> becomes another name for it, so
        an agent that still names it lands there.
      </span>
      {group === undefined ? (
        <span className="mt-2 block">
          Use it when a repository was renamed or moved, or a folder was pushed for the first time.
          If both projects hold the same fact, you will have it twice: a join does not merge them. A
          join cannot be undone.
        </span>
      ) : (
        <span className="mt-2 block">
          What comes in is yours alone at first. When you share it, everybody in {group} can read it
          under your name. This cannot be undone.
        </span>
      )}
      <label htmlFor={`join-${project.key}`} className="mt-2 block font-medium">
        Join it into
      </label>
      <Input
        id={`join-${project.key}`}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        placeholder="github.com/owner/new-name or design-team/budget"
        value={into}
        onChange={(event) => setInto(event.target.value)}
        className="mt-1 h-8 w-full rounded-md border border-line-strong bg-surface px-3 font-mono"
      />
    </ChangeDialog>
  );
}

function TreatmentCell({ project }: { project: ApiProject }) {
  const { treatment } = project;
  if (project.left_group !== undefined) return <Mark look={SEEN_BY.private}>closed to you</Mark>;
  const { audience } = use(Choosing);
  const note = treatment === "shared" ? audience(project.group) : null;
  const shown = project.group === undefined ? treatment : `${treatment} with ${project.group}`;
  return (
    <span className="flex flex-col gap-1">
      <Mark look={SEEN_BY[treatment]}>{project.chosen ? shown : `${shown} · not chosen yet`}</Mark>
      {note === null ? null : <span className="text-ink-muted">{note}</span>}
      {treatment === "shared" ? (
        <span className="text-ink-muted">
          {TOLD_STAYS}{" "}
          <Link to="/show" search={{ project: project.key }} className="underline">
            Choose what to show
          </Link>
        </span>
      ) : null}
    </span>
  );
}

function ChoiceCell({ project }: { project: ApiProject }) {
  const { sharing, pending, choose, groups } = use(Choosing);
  if (!sharing || project.left_group !== undefined) return null;
  if (project.kind === "path") {
    return (
      <span className="text-ink-muted">
        Cannot be shared: a folder is yours alone. To share its work, join it into a repository’s
        project or into a project of a group you are in.
      </span>
    );
  }
  if (project.kind !== "repository" && project.owned_by === undefined) {
    return <span className="text-ink-muted">yours alone</span>;
  }
  if (project.treatment === "shared") return <AskFirst project={project} to="private" />;
  return (
    <span className="flex flex-wrap gap-2">
      {project.owned_by !== undefined ? (
        <AskFirst project={project} to="shared" group={project.owned_by} named />
      ) : namesGroup(groups) ? (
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
      Also called{" "}
      {names.map((name, at) => (
        <Fragment key={name}>
          {at === 0 ? null : ", "}
          <Key text={name} />
        </Fragment>
      ))}
    </span>
  );
}

/** A folder's key, `file://<machine>/<path>`, as its machine and its path. */
function Name({ project }: { project: ApiProject }) {
  const { twins } = use(Choosing);
  if (project.kind === "path") {
    const same = twins(project);
    const folder = project.key.slice("file://".length);
    const at = folder.indexOf("/");
    return (
      <span className="flex flex-col">
        <span className="text-ink-muted">{folder.slice(0, at)}</span>
        <Key text={folder.slice(at)} />
        <OtherNames names={project.names} />
        {same.length === 0 ? null : (
          <span className="text-ink-muted break-normal">
            The same folder is also held under {same.join(", ")}. If it is one folder, join one of
            them into the other.
          </span>
        )}
      </span>
    );
  }
  return (
    <span>
      {project.name === null ? null : `${project.name} `}
      {project.name === null ? (
        <Key text={project.key} />
      ) : (
        <>
          (<Key text={project.key} />)
        </>
      )}
      {project.owned_by === undefined ? null : (
        <span className="block text-ink-muted">
          Belongs to {project.owned_by}
          {project.about === undefined ? "" : `: ${project.about}`}
        </span>
      )}
      {project.left_group === undefined ? null : (
        <span className="block text-ink-muted">
          You are no longer in {project.left_group}. What you wrote here is still yours: you can
          read it and export it, and delete it, except a task that somebody else has written a note
          on, claimed or closed, which stays with the group. The person who runs the server can put
          you back.
        </span>
      )}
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
    ? `${project} is shared: ${what} of yours became visible to ${sharedWithWords(group)}. A fact of yours that something holds back stays yours alone; open it to see why.`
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
  // Neither sentence is true until the answer is in, and neither is when it has not come.
  const known = projects.data !== undefined;
  const mine = (groups.data?.groups ?? []).filter((group) => group.mine).map((group) => group.name);
  return (
    <Page
      title="Projects"
      lead="The projects your agents work in, and who sees what you publish in each."
    >
      {known ? (
        <p>
          {sharing ? (
            `A project is private until you share it. Sharing shows ${namesGroup(mine) ? "the group you choose" : EVERYONE_WORDS} your facts there with a citation that can be looked up, and your tasks that are not steps of a plan. Everything else stays yours, and a fact that stays private says why when you open it. Whoever operates this server can read all of it.`
          ) : (
            <>
              You are the only person here, so everything is private to you.{" "}
              <Said text={capabilities?.dashboard.add_person ?? ""} />
            </>
          )}
        </p>
      ) : null}
      <LeftTeamsLink lead="You wrote in a team you are no longer in, and you can read it and delete it on" />
      <p role="status">{choice.isSuccess ? outcome(choice.data) : ""}</p>
      {choice.isError ? <ErrorPanel error={choice.error} /> : null}
      <Deleted />
      <Card label="Your projects">
        <QueryState query={projects} what="your projects" inset="p-4">
          {(data) => (
            <Choosing
              value={{
                sharing,
                groups: mine,
                audience: (group) => audienceNote(groups.data, group),
                twins: (project) => sameFolderOn(project, data.projects),
                ownerOf: (key) => data.projects.find((one) => one.key === key)?.owned_by,
                pending: choice.isPending,
                choose: choice.mutate,
              }}
            >
              <Listed projects={data.projects} />
            </Choosing>
          )}
        </QueryState>
      </Card>
      <NamedProjects
        projects={projects.data?.projects ?? NONE}
        groups={mine.filter((name) => name !== EVERYONE)}
        owners={projects.data?.owners ?? []}
      />
    </Page>
  );
}
