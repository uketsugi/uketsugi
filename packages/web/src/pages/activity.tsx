/**
 * Activity: what the sessions of each client name and version did, then the sessions a language
 * model read, where the server has one, and the recent rulings. A session is counted once in each
 * column it earned: it searched, it published, it had a call refused for a missing project.
 */
import {
  NOTE_SHORT,
  type ActivityClient,
  type ActivityReport,
  type ActivitySession,
} from "@uketsugi/contracts";
import { getRouteApi, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useTable } from "@tanstack/react-table";
import { useQuery } from "@tanstack/react-query";
import { ConnectAnAgent } from "../agent-absent.tsx";
import { activityQuery, notesQuery, removeAllNotes, removeNote } from "../api.ts";
import { Page, useChange } from "../shell.tsx";
import { columnsFor, DataTable, features } from "../table.tsx";
import { dayOf } from "../time.ts";
import { Ago, Button, Card, FILTER_LINK, QueryState } from "../ui.tsx";
import { ChangeDialog } from "../dialog.tsx";
import { Rulings } from "./rulings.tsx";

const route = getRouteApi("/activity");

/** The periods the page offers, in days, and the one a bare address shows. Each is asked for by number. */
export const PERIODS = [1, 7, 30, 90] as const;
const DEFAULT_PERIOD = 7;

const column = columnsFor<ActivityClient>();

const columns = column.columns([
  column.accessor("client", { header: "Client" }),
  column.accessor((row) => row.version ?? "", {
    id: "version",
    header: "Version",
    cell: (cell) => (cell.getValue() === "" ? "not sent" : cell.getValue()),
  }),
  column.accessor("sessions", { header: "Sessions" }),
  column.accessor("searched", { header: "Searched" }),
  column.accessor("published", { header: "Published" }),
  column.accessor("refused", { header: "Refused for a missing project" }),
]);

function Clients({ report, days }: { report: ActivityReport; days: number }) {
  const table = useTable({ features, columns, data: report.clients });
  if (report.clients.length === 0) {
    // Older sessions whose reading waits are listed below: the page does not say that nothing is there.
    return report.recent.length === 0 ? (
      <ConnectAnAgent days={days} />
    ) : (
      <p className="text-ink-muted">
        No agent of yours has made a call in the last {days === 1 ? "day" : `${days} days`}. The
        sessions below are older ones whose reading by a language model waits or failed.
      </p>
    );
  }
  const since = dayOf(report.since);
  return <DataTable table={table} caption={`Sessions by client since ${since}`} />;
}

/** A session the language model was given something of to read. */
type ReadSession = ActivitySession & { digest: NonNullable<ActivitySession["digest"]> };

const readColumn = columnsFor<ReadSession>();

const readColumns = readColumn.columns([
  readColumn.accessor("session", { header: "Session" }),
  readColumn.accessor("client", { header: "Client" }),
  readColumn.accessor((row) => row.project ?? "", { id: "project", header: "Project" }),
  readColumn.accessor((row) => row.digest.at ?? "", {
    id: "read",
    header: "Read",
    cell: (cell) => (cell.getValue() === "" ? "not yet" : <Ago at={cell.getValue()} />),
  }),
  readColumn.accessor((row) => row.digest.input_tokens, { id: "in", header: "Tokens in" }),
  readColumn.accessor((row) => row.digest.output_tokens, { id: "out", header: "Tokens out" }),
  readColumn.display({
    id: "provider",
    header: "Provider",
    cell: ({ row }) => {
      const { failure, waiting } = row.original.digest;
      if (failure !== null && failure !== undefined) {
        return (
          <>
            Failed or refused <Ago at={failure.at} />: {failure.reason}
          </>
        );
      }
      return waiting ?? "";
    },
  }),
]);

/** How many sessions a press of "Show more" adds to a list. */
const PART = 20;

/**
 * The person's sessions of the days chosen that the server's language model read once they were
 * over, newest first, with what each reading cost. On a server with no such model there are none,
 * and nothing is shown. The list comes in parts: it says how many of the days' sessions it covers,
 * and a button asks for more.
 */
function ReadByModel({ report, more }: { report: ActivityReport; more: (() => void) | undefined }) {
  const read = report.recent.filter((session): session is ReadSession => session.digest !== null);
  const table = useTable({ features, columns: readColumns, data: read });
  if (read.length === 0) return null;
  return (
    <Card label="Sessions a language model read">
      <h2 className="px-4 pt-4 font-semibold">Sessions a language model read</h2>
      <p className="px-4 pb-2 text-ink-muted">
        Once a session is over, the model this server was given reads the last thing its agent said
        and writes down what the agent did not. Where the Claude Code plugin sends them, it also
        reads what you typed and the agent&rsquo;s final answer of every turn, and the text is
        deleted once read; a password typed into a prompt goes too. Set the plugin&rsquo;s capture
        option to false to send none of it. The facts it wrote say so on the Facts page. Where the
        provider failed or refused the call (a key or an account it refuses), the provider&rsquo;s
        words are shown beside it. How long a reading waits is on{" "}
        <Link to="/your-data" className="rounded-sm font-medium underline">
          Your data
        </Link>
        .
      </p>
      <DataTable table={table} caption="Your recent sessions a language model read" />
      {more === undefined ? null : (
        <div className="space-y-2 px-4 py-3">
          <p className="text-ink-muted">
            The newest {report.recent.length} of these {report.recent_total} sessions.
          </p>
          <Button size="sm" onClick={more}>
            Show {PART} more
          </Button>
        </div>
      )}
    </Card>
  );
}

/**
 * Older sessions whose reading by the language model waits or failed, which the newest ones of the
 * list leave out: the page says that they are there and how many, whatever the newest are. Its
 * button is only where the list of read sessions, which has the other, is not drawn.
 */
function WaitingNotListed({ count, more }: { count: number; more: (() => void) | undefined }) {
  if (count === 0) return null;
  return (
    <Card label="Sessions waiting to be read">
      <div className="space-y-2 p-4">
        <p>
          {count === 1
            ? "1 older session is not in the list: its reading by a language model waits or failed."
            : `${count} older sessions are not in the list: their reading by a language model waits or failed.`}
        </p>
        {more === undefined ? null : (
          <Button size="sm" onClick={more}>
            Show {PART} more
          </Button>
        )}
      </div>
    </Card>
  );
}

/** Removes the note one session left, asked about first. */
function RemoveNote({ id, session }: { id: string; session: string }) {
  const removed = useChange(
    (csrf) => removeNote(id, csrf),
    (client) => client.invalidateQueries({ queryKey: ["notes"] }),
  );
  return (
    <ChangeDialog
      mutation={removed}
      trigger={<Button size="sm" tone="danger" aria-label={`Remove the note of ${session}…`} />}
      triggerText="Remove note…"
      title="Remove this note?"
      keep="Keep the note"
      text="Remove the note"
    >
      The note, and what this session said that a language model has not read yet, are deleted. The
      next brief says the session left no note. Facts a model already wrote from it stay: open them
      on the Facts page to correct or redact them.
    </ChangeDialog>
  );
}

/** A note's `**bold**` and `code`, which agents write as markdown, shown as such; the rest is left as written. */
function Marked({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/).map((part, at) =>
        at % 2 === 0 ? (
          part
        ) : part.startsWith("`") ? (
          <code key={at} className="font-mono">
            {part.slice(1, -1)}
          </code>
        ) : (
          <strong key={at}>{part.slice(2, -2)}</strong>
        ),
      )}
    </>
  );
}

/** Removes every note and every turn waiting for the model at once, after saying how many there are and what stays. */
function RemoveAllNotes({ notes, turns }: { notes: number; turns: number }) {
  const removed = useChange(
    (csrf) => removeAllNotes(csrf),
    (client) => client.invalidateQueries({ queryKey: ["notes"] }),
  );
  const said = [
    ...(notes === 0 ? [] : [notes === 1 ? "1 note" : `${notes} notes`]),
    ...(turns === 0
      ? []
      : [turns === 1 ? "1 turn waiting for a model" : `${turns} turns waiting for a model`]),
  ].join(" and ");
  return (
    <ChangeDialog
      mutation={removed}
      trigger={<Button size="sm" tone="danger" />}
      triggerText="Remove all…"
      title={`Remove ${said}?`}
      keep="Keep them"
      text="Remove them all"
    >
      {`${said}, in every project, will be deleted. The next briefs say their sessions left no note. Your facts and tasks stay, and so do the facts a model already wrote; a reading already under way may still write facts from what it read. Nobody else's notes are touched.`}
    </ChangeDialog>
  );
}

/** One note: a few lines of it, and a way to open it whole. */
function Note({ session }: { session: ActivitySession }) {
  const [whole, setWhole] = useState(false);
  const { id, session: name, project, note } = session;
  if (note === null) return null;
  return (
    <li className="space-y-1.5 p-4">
      <p className="text-ink-muted">
        {name} · {project ?? "no project"} · <Ago at={note.at} />
      </p>
      <p className={`break-words whitespace-pre-wrap ${whole ? "" : "line-clamp-4"}`}>
        <Marked text={note.text} />
      </p>
      <div className="flex gap-2">
        {note.text.length > 240 ? (
          <Button size="sm" onClick={() => setWhole(!whole)} aria-expanded={whole}>
            {whole ? "Show less" : "Show the whole note"}
          </Button>
        ) : null}
        <RemoveNote id={id} session={name} />
      </div>
    </li>
  );
}

/** Every note the person's sessions left, however old, newest first and in parts, which the next session's brief tells of. */
function Notes() {
  const [limit, setLimit] = useState(PART);
  const notes = useQuery(notesQuery(limit));
  if (notes.data === undefined) return null;
  const { total, turns } = notes.data;
  if (total === 0 && turns === 0) return null;
  return (
    <Card label="Notes your sessions left">
      <h2 className="px-4 pt-4 font-semibold">
        Notes your sessions left{total === 0 ? "" : ` (${total})`}
      </h2>
      <p className="px-4 pb-2 text-ink-muted">{NOTE_SHORT}</p>
      <div className="px-4 pb-2">
        <RemoveAllNotes notes={total} turns={turns} />
      </div>
      <ul className="divide-y divide-line">
        {notes.data.notes.map((session) => (
          <Note key={session.id} session={session} />
        ))}
      </ul>
      {total > notes.data.notes.length ? (
        <div className="space-y-2 p-4">
          <p className="text-ink-muted">
            The newest {notes.data.notes.length} of {total}.
          </p>
          <Button size="sm" onClick={() => setLimit(limit + PART)}>
            Show {PART} more
          </Button>
        </div>
      ) : null}
    </Card>
  );
}

function Periods() {
  return (
    <nav aria-label="Period" className="flex flex-wrap gap-2">
      {PERIODS.map((days) => (
        <Link
          key={days}
          to="/activity"
          search={{ days: days === DEFAULT_PERIOD ? undefined : days }}
          activeOptions={{ exact: true }}
          className={FILTER_LINK}
        >
          {days === 1 ? "1 day" : `${days} days`}
        </Link>
      ))}
    </nav>
  );
}

export function ActivityPage() {
  const { days = DEFAULT_PERIOD } = route.useSearch();
  const [limit, setLimit] = useState(PART);
  const activity = useQuery(activityQuery(days, undefined, limit));
  const { recent, recent_total: total } = activity.data ?? { recent: [], recent_total: 0 };
  const more = recent.length < total ? () => setLimit(limit + PART) : undefined;
  return (
    <Page
      title="Activity"
      lead="What your agents' sessions did, and what was ruled on their facts."
    >
      <Periods />
      <Card label="Sessions by client">
        <h2 className="px-4 pt-4 pb-2 font-semibold">Sessions by client</h2>
        <QueryState query={activity} what="activity" inset="p-4">
          {(data) => <Clients report={data} days={days} />}
        </QueryState>
      </Card>
      <Notes />
      {activity.data === undefined ? null : (
        <>
          <ReadByModel report={activity.data} more={more} />
          <WaitingNotListed
            count={activity.data.waiting_not_listed}
            more={recent.some((session) => session.digest !== null) ? undefined : more}
          />
        </>
      )}
      <Rulings />
    </Page>
  );
}
