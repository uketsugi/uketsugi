/**
 * Named projects, on Projects: the project of work that no origin remote names, such as a
 * household, a trip, a client or a research group's reading. A person makes one here, `me/<slug>`
 * for themself or `<group>/<slug>` for a group they are in; no agent can. An agent then learns it
 * from the instruction file of the directory it works in and from nowhere else, so every named
 * project the person has is shown with the line that goes in that file.
 */
import { groupKey, ownerForm } from "@uketsugi/contracts";
import type { ApiProject, NewProjectRequest, ProjectList } from "@uketsugi/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { createProject, projectsQuery } from "../api.ts";
import { useSession } from "../shell.tsx";
import {
  Button,
  Card,
  CodeBlock,
  ErrorPanel,
  INLINE_CODE,
  Key,
  submitOnce,
  TextBox,
} from "../ui.tsx";

const TITLE = "A project for work that no repository names";
/** The most characters a slug may have: the contract's limit on `NewProjectRequest.slug`. */
const SLUG_LENGTH = 63;
/** The most characters a display name may have: the contract's limit on `NewProjectRequest.name`. */
const NAME_LENGTH = 120;
/** The most characters a line on the work may have: the contract's limit on `NewProjectRequest.about`. */
const ABOUT_LENGTH = 200;
/** The most characters of a group's short name: the contract's limit on `NewProjectRequest.owner`. */
const OWNER_LENGTH = 40;
/** What the first choice of the form stands for: the person's own project, `me/<slug>`. */
const MINE = "";

/**
 * The line that tells an agent the project of a directory. These are the words that were tried:
 * with them in a directory's `CLAUDE.md`, Claude Code 2.1.325 searched and published under the
 * named project from its first question, and with nothing said it made no call at all.
 */
function instructionLine(key: string): string {
  return `The uketsugi project for this directory is \`${key}\`.`;
}

/** Makes a named project. A slug the server refuses is answered here, in the server's words. */
/** The choice of whose project it is: the person's alone, or one of their groups'. */
function WhoseProject({
  groups,
  group,
  onGroup,
}: {
  groups: string[];
  group: string;
  onGroup: (group: string) => void;
}) {
  if (groups.length === 0) return null;
  return (
    <>
      <label htmlFor="project-group" className="block font-medium">
        Whose project
      </label>
      <select
        id="project-group"
        value={group}
        onChange={(event) => onGroup(event.target.value)}
        className="h-8 max-w-full rounded-md border border-line-strong bg-surface px-2"
      >
        <option value={MINE}>Mine alone</option>
        {groups.map((name) => (
          <option key={name} value={name}>
            {name}’s: everyone in the group names it and sees it
          </option>
        ))}
      </select>
    </>
  );
}

/** What only a group's project asks: its one line, who sees it, and the key agents will name it by. */
function GroupLines({
  form,
  set,
  part,
}: {
  form: Form;
  set: <K extends keyof Form>(key: K) => (value: Form[K]) => void;
  part: string | null | undefined;
}) {
  const { about, meant, owner, slug } = form;
  const given = part === null ? owner : (part ?? null);
  return (
    <>
      {part === null ? (
        <>
          <label htmlFor="project-owner" className="block font-medium">
            A short name for the group in its projects’ keys
          </label>
          <TextBox
            id="project-owner"
            required
            maxLength={OWNER_LENGTH}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={owner}
            onText={set("owner")}
            width="w-56"
          />
          <p className="text-ink-muted">
            The group’s name has no letters or digits to make one from. A key is lower-case letters,
            digits and hyphens.
          </p>
        </>
      ) : null}
      <p className="text-ink-muted">
        Agents will name it{" "}
        <code className={INLINE_CODE}>
          <Key text={groupKey(given, slug) ?? "…"} />
        </code>
        .
      </p>
      <label htmlFor="project-about" className="block font-medium">
        What the work is, in one line (optional)
      </label>
      <TextBox
        id="project-about"
        maxLength={ABOUT_LENGTH}
        autoComplete="off"
        value={about}
        onText={set("about")}
        width="w-96"
      />
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={meant}
          onChange={(event) => set("meant")(event.target.checked)}
        />
        Everybody in the group sees this name and line. A phone number or an e-mail address in them
        is meant.
      </label>
    </>
  );
}

/** What the form holds: the group is `MINE` for a project of the person's own. */
interface Form {
  slug: string;
  name: string;
  group: string;
  about: string;
  meant: boolean;
  owner: string;
}
const BLANK: Form = { slug: "", name: "", group: MINE, about: "", meant: false, owner: "" };

/** What the form sends: a group's project carries its group, who sees its line and, where asked, its short name. */
function requestOf(form: Form): NewProjectRequest {
  const { slug, name, group, about, meant, owner } = form;
  return {
    slug,
    ...(name.trim() === "" ? {} : { name }),
    ...(group === MINE
      ? {}
      : {
          group,
          shown_to_group: meant,
          ...(about.trim() === "" ? {} : { about }),
          ...(owner.trim() === "" ? {} : { owner }),
        }),
  };
}

/** The slug, after the part of the key that is fixed, and the button that makes the project. */
function SlugRow(props: {
  prefix: string;
  slug: string;
  onSlug: (slug: string) => void;
  pending: boolean;
}) {
  const { prefix, slug, onSlug, pending } = props;
  return (
    <>
      <label htmlFor="slug" className="block font-medium">
        Slug
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex min-w-0 items-center gap-1 font-mono">
          <span aria-hidden className="whitespace-nowrap">
            {prefix}
          </span>
          <TextBox
            id="slug"
            required
            maxLength={SLUG_LENGTH}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            aria-describedby="slug-rule"
            value={slug}
            onText={onSlug}
            width="w-56 min-w-0"
          />
        </span>
        <Button type="submit" tone="primary" disabled={pending}>
          Make the project
        </Button>
      </div>
    </>
  );
}

function Make({
  groups,
  owners,
  projects,
}: {
  groups: string[];
  projects: ApiProject[];
  owners: NonNullable<ProjectList["owners"]>;
}) {
  const { csrf } = useSession();
  const client = useQueryClient();
  const [form, setForm] = useState(BLANK);
  const set =
    <K extends keyof Form>(key: K) =>
    (value: Form[K]) =>
      setForm((was) => ({ ...was, [key]: value }));
  const { slug, name, group } = form;
  const part = owners.find((one) => one.group === group)?.owner;
  const prefix = group === MINE ? "me/" : `${ownerForm(part ?? form.owner) ?? "…"}/`;
  const make = useMutation({
    mutationFn: () =>
      createProject(requestOf({ ...form, owner: part === null ? form.owner : "" }), csrf),
    onSuccess: () => {
      setForm((was) => ({ ...was, slug: "", name: "", about: "", meant: false }));
      return client.invalidateQueries({ queryKey: projectsQuery.queryKey });
    },
  });
  // A second Enter while the first is on its way would be refused: the project exists by then.
  return (
    <form onSubmit={submitOnce(make.isPending, make.mutate)} className="space-y-2">
      <WhoseProject groups={groups} group={group} onGroup={set("group")} />
      <SlugRow prefix={prefix} slug={slug} onSlug={set("slug")} pending={make.isPending} />
      <p id="slug-rule" className="text-ink-muted">
        Lower-case letters, digits and hyphens, starting with a letter or a digit. The slug never
        changes.{" "}
        {group === MINE ? (
          <>
            The project is named <code className={INLINE_CODE}>me/</code> followed by the slug.
          </>
        ) : (
          "The project is named by the group’s short name and then the slug. The group’s first project fixes the short name, and it stays whatever happens to the group’s own name."
        )}
      </p>
      <label htmlFor="project-name" className="block font-medium">
        Display name (optional)
      </label>
      <TextBox
        id="project-name"
        maxLength={NAME_LENGTH}
        autoComplete="off"
        value={name}
        onText={set("name")}
        width="w-80"
      />
      {group === MINE ? null : <GroupLines form={form} set={set} part={part} />}
      <p role="status" className="empty:hidden">
        {make.isSuccess && projects.some((project) => project.key === make.data.key)
          ? `${make.data.key} is made. Your agent does not know it yet: put its line, shown below, in the instruction file of the directory you work in.`
          : ""}
      </p>
      {make.isError ? <ErrorPanel error={make.error} /> : null}
    </form>
  );
}

/** The line for each named project, and where it goes. */
function Lines({ named }: { named: ApiProject[] }) {
  if (named.length === 0) return null;
  return (
    <div className="space-y-2 border-t border-line pt-4">
      <h3 className="font-semibold">Tell your agent</h3>
      <p>
        An agent learns a named project from the instruction file of the directory it works in. Put
        the project’s line in that file, then start a new conversation in that directory. For Claude
        Code the file is <code className={INLINE_CODE}>CLAUDE.md</code> in that directory. For
        another harness it is the instruction file your harness reads in that directory.
      </p>
      <ul className="space-y-2">
        {named.map((project) => (
          <li key={project.key}>
            <CodeBlock text={instructionLine(project.key)} label={`the line for ${project.key}`} />
          </li>
        ))}
      </ul>
    </div>
  );
}

export function NamedProjects({
  projects,
  groups,
  owners,
}: {
  projects: ApiProject[];
  groups: string[];
  owners: NonNullable<ProjectList["owners"]>;
}) {
  return (
    <Card label={TITLE}>
      <div className="space-y-4 p-4">
        <div className="space-y-2">
          <h2 className="font-semibold">{TITLE}</h2>
          <p>
            Most people never need this. An agent names the project it works in by the repository’s
            origin remote or, where there is none, by this machine’s name and the directory it
            started in, and it uses memory there with nothing typed. A name of your own is for work
            you want kept under a name and not a path: a household, a trip, a client, a research
            group’s reading.
          </p>
          <p>
            Make a named project here, then tell your agent its name: once the project is made, this
            page shows the line to put in the directory’s instruction file. A project of your own is
            yours alone and stays private. A project of a group you are in is named, and seen to
            exist, by that group’s people and nobody else; each of them chooses whether to share
            what they write in it.
          </p>
        </div>
        <Make groups={groups} owners={owners} projects={projects} />
        <Lines named={projects.filter((project) => project.kind === "named")} />
      </div>
    </Card>
  );
}
