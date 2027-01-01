/** The words a person's sessions kept for a reader, counted and removed: closing notes and the turns waiting for a model. */
import type { KeptWords } from "@uketsugi/core";
import { sql } from "kysely";
import type { Db } from "./codec.ts";

/** How many notes and how many waiting turns the person's sessions hold. */
export async function keptIn(db: Db, orgId: string, principalId: string): Promise<KeptWords> {
  const { rows } = await sql<KeptWords>`
    select
      (select count(*)::int from sessions
        where org_id = ${orgId} and principal_id = ${principalId} and note_text <> '') as notes,
      (select count(*)::int from session_turns where org_id = ${orgId} and session_id in (
        select id from sessions where org_id = ${orgId} and principal_id = ${principalId})) as turns`.execute(
    db,
  );
  return rows[0] ?? { notes: 0, turns: 0 };
}

/** Removes the turns of the person's that wait for the model, and says how many there were. */
export async function clearTurnsIn(db: Db, orgId: string, principalId: string): Promise<number> {
  const gone = await sql`delete from session_turns where org_id = ${orgId} and session_id in (
    select id from sessions where org_id = ${orgId} and principal_id = ${principalId})`.execute(db);
  return Number(gone.numAffectedRows ?? 0);
}

/** Removes the person's notes and their waiting turns, in the one unit `db` is, and says what was removed. */
export async function clearNotesIn(db: Db, orgId: string, principalId: string): Promise<KeptWords> {
  const was = await keptIn(db, orgId, principalId);
  await clearTurnsIn(db, orgId, principalId);
  await sql`update sessions set note_text = null, note_final = null, note_at = null
    where org_id = ${orgId} and principal_id = ${principalId}`.execute(db);
  return was;
}
