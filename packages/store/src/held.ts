/**
 * What one person holds in the store, counted for an edition that holds a person to a bound, and
 * what the store drops by itself because nothing will read it. Each count stops at the bound it
 * is given, so that what is read is never more than the bound: a person at 200,000 sessions is
 * asked of 200,000 index entries and no more.
 */
import { sql, type Kysely, type RawBuilder } from "kysely";
import { didSomething } from "./session-rows.ts";

/** Whose sessions and invitations are counted. */
export interface Whose {
  readonly orgId: string;
  readonly principalId: string;
}

/**
 * A count of the rows a statement selects for a person, as many as `bound` at most, asked as
 * `(db, who, bound, ...what the statement takes)`.
 */
const counting =
  <Args extends unknown[]>(rows: (who: Whose, ...args: Args) => RawBuilder<unknown>) =>
  async (db: Kysely<unknown>, who: Whose, bound: number, ...args: Args): Promise<number> => {
    const { rows: found } = await sql<{
      n: number;
    }>`select count(*)::int as n from (${rows(who, ...args)}
      limit ${bound}) s`.execute(db);
    return found[0]?.n ?? 0;
  };

const sessionsOf = (who: Whose) =>
  sql`select 1 from sessions where org_id = ${who.orgId} and principal_id = ${who.principalId}`;

/** The sessions the person has. */
export const sessionsHeld = counting(sessionsOf);

/** The sessions begun since a moment. The sessions' index holds `last_call_at`, so only the rows since are read. */
export const sessionsBegunSince = counting(
  (who, since: Date) =>
    sql`${sessionsOf(who)} and last_call_at >= ${since} and first_call_at >= ${since}`,
);

/** The projects the person's sessions are in. */
export const projectsHeld = counting(
  (who) => sql`select distinct project from sessions
    where org_id = ${who.orgId} and principal_id = ${who.principalId} and project is not null`,
);

/** The turns waiting for the model in sessions that were called since a moment. */
export const turnsWaitingSince = counting(
  (who, since: Date) => sql`select 1 from sessions s
    join session_turns t on t.org_id = s.org_id and t.session_id = s.id
    where s.org_id = ${who.orgId} and s.principal_id = ${who.principalId} and s.last_call_at >= ${since}`,
);

/** The invitations the person made that nobody has used and that have not run out. */
export const openInvitations = counting(
  (who, now: Date) => sql`select 1 from invitations where org_id = ${who.orgId}
    and created_by = ${who.principalId} and used_at is null and expires_at > ${now}`,
);

const inProject = counting(
  (who, project: string) => sql`${sessionsOf(who)} and project = ${project}`,
);

/** Whether the person already has a session in the project. */
export async function hasSessionIn(
  db: Kysely<unknown>,
  who: Whose,
  project: string,
): Promise<boolean> {
  return (await inProject(db, who, 1, project)) > 0;
}

/** Drops the sessions that hold nothing and were last called before a moment: no call, no refused call, no note and no turn. */
export async function dropEmptySessions(db: Kysely<unknown>, before: Date): Promise<void> {
  await sql`delete from sessions s
    where s.last_call_at < ${before} and not ${didSomething("s")}
      and not exists (select 1 from session_turns t where t.org_id = s.org_id and t.session_id = s.id)`.execute(
    db,
  );
}
