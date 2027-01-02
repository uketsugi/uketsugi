/**
 * What a session row is read as: the columns, the predicate for a session that has anything to
 * show for itself, and how a note's three columns and a model's reading are folded into a `Session`.
 */
import type { Session, SessionNote } from "@uketsugi/core";
import { sql, type ExpressionBuilder, type SelectQueryBuilder, type Selectable } from "kysely";
import type { Database } from "./schema.ts";

/**
 * Whether a session has anything to show for itself: a call, one refused, or a note. A session
 * its harness began and nothing more came of has none: no brief tells of it, Activity does not
 * count it, and it puts no project on its person's list. `table` is the name a statement knows
 * `sessions` by.
 */
export function didSomething(table: "sessions" | "s") {
  const of = sql.raw(table);
  return sql<boolean>`(${of}.calls > 0 or ${of}.refused_calls > 0 or ${of}.note_text is not null)`;
}

/** Whether a session's reading by the model step waits or failed. */
const waits = (eb: ExpressionBuilder<Database, "sessions">) =>
  eb.or([eb("digestFailure", "is not", null), eb("digestWaiting", "is not", null)]);

/**
 * The sessions Activity lists: those that did something and made a call from `since` on, and those whose reading by
 * the model step waits or failed, whatever their age. It is news to the person, and `recent` and
 * its count are made by this one condition.
 */
export const listedSince = (since: Date) => (eb: ExpressionBuilder<Database, "sessions">) =>
  eb.and([didSomething("sessions"), eb.or([eb("lastCallAt", ">=", since), waits(eb)])]);

/** The sessions that did something and whose reading by the model step waits or failed, whatever their age. */
export const waitingToBeRead = (eb: ExpressionBuilder<Database, "sessions">) =>
  eb.and([didSomething("sessions"), waits(eb)]);

/** How many of a person's sessions (`mine`, from `sessions`) meet a condition. */
export function countSessions(
  mine: SelectQueryBuilder<Database, "sessions", object>,
  where: typeof waitingToBeRead,
): Promise<number> {
  return mine
    .where(where)
    .select((eb) => eb.fn.countAll<number>().as("n"))
    .executeTakeFirstOrThrow()
    .then((row) => Number(row.n));
}

/** A note as its three columns hold it; they are set together or not at all (`sessions_note_whole`). */
export function noteColumns(note: SessionNote | null) {
  return {
    noteText: note?.text ?? null,
    noteFinal: note?.final ?? null,
    noteAt: note?.at ?? null,
  };
}

/**
 * What a session is read as: every column but the facts chosen for the next brief, which are read
 * by themselves (`picks`) and never with a session.
 */
export const COLUMNS = [
  "orgId",
  "id",
  "principalId",
  "displayId",
  "clientName",
  "clientVersion",
  "conversationId",
  "project",
  "firstCallAt",
  "lastCallAt",
  "lastSearchAt",
  "lastPublishAt",
  "refusedCalls",
  "calls",
  "briefedAt",
  "ranCheck",
  "noteText",
  "noteFinal",
  "noteAt",
  "digestedAt",
  "modelInputTokens",
  "modelOutputTokens",
  "digestFailedAt",
  "digestFailure",
  "digestWaiting",
] as const;

export function toSession(
  row: Pick<Selectable<Database["sessions"]>, (typeof COLUMNS)[number]>,
): Session {
  const {
    noteText,
    noteFinal,
    noteAt,
    modelInputTokens,
    modelOutputTokens,
    digestFailedAt,
    digestFailure,
    digestWaiting,
    ...session
  } = row;
  const noted = noteText !== null && noteFinal !== null && noteAt !== null;
  return {
    ...session,
    note: noted ? { text: noteText, final: noteFinal, at: noteAt } : null,
    modelTokens: { input: modelInputTokens, output: modelOutputTokens },
    digestFailure:
      digestFailedAt === null || digestFailure === null
        ? null
        : { at: digestFailedAt, reason: digestFailure },
    digestWaiting,
  };
}
