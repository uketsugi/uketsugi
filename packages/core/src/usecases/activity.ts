/**
 * Activity, as the dashboard reads it: per client name and version, how many of the person's
 * sessions searched, published and were refused for a missing project, and their recent sessions,
 * each with the note it left and what the model step spent on it where it read one. It is read from the directory, and
 * only the person's own part of it: nobody sees another person's sessions. Nothing here reads a
 * fact's text.
 */
import type {
  ActivityParams,
  ActivityReport,
  ActivitySession,
  NoteList,
  NoteListParams,
  NoteRemoved,
  NotesRemoved,
} from "@uketsugi/contracts";
import { DAY_MS } from "@uketsugi/contracts";
import type { Caller, Session } from "../domain.ts";
import { notFound } from "../failure.ts";
import { stillHere } from "../identity.ts";
import type { CorePorts } from "../ports.ts";

/** Whether a session's reading by the model waits or failed. */
const waits = ({ digestFailure, digestWaiting }: Session) =>
  digestFailure !== null || digestWaiting !== null;

function sessionRow(session: Session): ActivitySession {
  const { digestedAt, modelTokens, digestFailure, digestWaiting } = session;
  // A session no model was ever given anything of, and that no reading failed on or waits for, has none to show.
  const unread =
    digestedAt === null &&
    modelTokens.input + modelTokens.output === 0 &&
    digestFailure === null &&
    digestWaiting === null;
  return {
    session: session.displayId,
    id: session.id,
    client: session.clientName,
    version: session.clientVersion,
    project: session.project,
    first_call_at: session.firstCallAt.toISOString(),
    last_call_at: session.lastCallAt.toISOString(),
    last_search_at: session.lastSearchAt?.toISOString() ?? null,
    last_publish_at: session.lastPublishAt?.toISOString() ?? null,
    refused_calls: session.refusedCalls,
    note:
      session.note === null
        ? null
        : {
            text: session.note.text,
            final: session.note.final,
            at: session.note.at.toISOString(),
          },
    digest: unread
      ? null
      : {
          at: digestedAt?.toISOString() ?? null,
          input_tokens: modelTokens.input,
          output_tokens: modelTokens.output,
          failure:
            digestFailure === null
              ? null
              : { at: digestFailure.at.toISOString(), reason: digestFailure.reason },
          waiting: digestWaiting,
        },
  };
}

/**
 * Activity over the last `days` days. The recording share is read per harness and version: the
 * server cannot see the model, so the client is what it counts by.
 */
export async function activityReport(
  ports: Pick<CorePorts, "store" | "clock">,
  caller: Caller,
  params: ActivityParams,
): Promise<ActivityReport> {
  const since = new Date(ports.clock.now().getTime() - params.days * DAY_MS);
  const { sessions } = ports.store;
  const [rows, recent, recentTotal, waiting] = await Promise.all([
    sessions.activity(caller.orgId, caller.principalId, since),
    sessions.recent(caller.orgId, caller.principalId, params.limit ?? 20, since),
    sessions.recentCount(caller.orgId, caller.principalId, since),
    sessions.waitingCount(caller.orgId, caller.principalId),
  ]);
  return {
    since: since.toISOString(),
    clients: rows.map((row) => ({
      client: row.clientName,
      version: row.clientVersion,
      sessions: row.sessions,
      searched: row.searched,
      published: row.published,
      refused: row.refused,
    })),
    recent: recent.map(sessionRow),
    recent_total: recentTotal,
    waiting_not_listed: waiting - recent.filter(waits).length,
  };
}

/** The newest `limit` notes of the person's, in every project and however old, and how many there are in all, which the page that speaks of them shows. */
export async function listNotes(
  ports: Pick<CorePorts, "store">,
  caller: Caller,
  params: NoteListParams,
): Promise<NoteList> {
  const { sessions } = ports.store;
  const { orgId, principalId } = caller;
  const [noted, kept] = await Promise.all([
    sessions.noted(orgId, principalId, params.limit ?? 20),
    sessions.kept(orgId, principalId),
  ]);
  return { notes: noted.map(sessionRow), total: kept.notes, turns: kept.turns };
}

/**
 * Removes the note of one of the person's sessions, any of the ones `listNotes` gives, by its
 * whole id (the display id is the last four characters of it, and two can be alike), with the
 * turns kept for the model step. A session is one person's. What a model already wrote from the
 * note stays as the facts it wrote, which the person corrects or redacts as any other fact.
 */
export async function removeNote(
  ports: Pick<CorePorts, "store">,
  caller: Caller,
  id: string,
): Promise<NoteRemoved> {
  const { sessions } = ports.store;
  const session = (await sessions.noted(caller.orgId, caller.principalId)).find(
    (entry) => entry.id === id,
  );
  if (session === undefined) throw notFound("session with a note", id);
  await sessions.clearNote(caller.orgId, session.id);
  return { session: session.displayId };
}

/** Removes every note of the person's, and the turns kept for the model step. Facts and tasks stay; nobody else's is touched. */
export async function removeAllNotes(
  ports: Pick<CorePorts, "store">,
  caller: Caller,
): Promise<NotesRemoved> {
  // Where the person has moved on, their notes are with them there: not "none removed" from the old place.
  await stillHere(ports, caller);
  const { notes, turns } = await ports.store.sessions.clearNotes(caller.orgId, caller.principalId);
  return { removed: notes, turns };
}
