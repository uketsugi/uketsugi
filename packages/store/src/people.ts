/**
 * What an edition that runs on the store's database asks of its people, by name: who is in an
 * organization, who has left, who administers it, and the holds that keep a person where they are
 * while a plan is settled. The rows are the store's, so what having left means is said here once
 * and an edition names no table. Each read runs on the connection it is given, which is the
 * caller's own transaction where it has one: another connection would wait on the locks held.
 */
import { sql, type Kysely } from "kysely";
import { erasedSubject } from "./erase.ts";
import { administersIn } from "./administrator.ts";
import { inStoreNames } from "./codec.ts";

/** A person who is in an organization now. */
export interface LivePerson {
  readonly orgId: string;
  readonly id: string;
  readonly subject: string;
  readonly administrator: boolean;
}

/** Whom to ask for: the people of an organization, one person wherever they are, or whoever signs in as this subject. */
export type LiveWho =
  | { readonly orgId: string; readonly id?: string }
  | { readonly id: string }
  | { readonly subject: string };

function liveRows(db: Kysely<unknown>, who: LiveWho) {
  let rows = inStoreNames(db)
    .selectFrom("principals")
    .select(["orgId", "id", "subject", "administrator"])
    .where("removedAt", "is", null);
  if ("orgId" in who) rows = rows.where("orgId", "=", who.orgId);
  if ("id" in who && who.id !== undefined) rows = rows.where("id", "=", who.id);
  if ("subject" in who) rows = rows.where("subject", "=", who.subject);
  return rows;
}

/** The people who are in an organization now, or the one person, or the one whose sign-in id this is. */
export function livePeople(db: Kysely<unknown>, who: LiveWho): Promise<LivePerson[]> {
  return liveRows(db, who).execute();
}

/**
 * How many people are there, as many as `atMost` at most: where code asks only whether anybody
 * is, or whether there are two, the store does not send the people of a team of hundreds.
 */
export async function countLivePeople(
  db: Kysely<unknown>,
  who: LiveWho,
  atMost: number,
): Promise<number> {
  return (await liveRows(db, who).limit(atMost).execute()).length;
}

/** Whether the person's row in the organization says they administer it, whether or not they have left since. */
export const administers = (
  db: Kysely<unknown>,
  { orgId, id }: { readonly orgId: string; readonly id: string },
): Promise<boolean> => administersIn(inStoreNames(db), orgId, id);

/** Every organization a person is in or has left. */
export async function organizationsEverIn(db: Kysely<unknown>, id: string): Promise<string[]> {
  const rows = await inStoreNames(db)
    .selectFrom("principals")
    .select("orgId")
    .where("id", "=", id)
    .execute();
  return rows.map((row) => row.orgId);
}

/**
 * Holds a person where they are by their own row, which every road that moves or ends a person
 * changes, until the transaction ends. Returns the organizations they are in, read under the
 * hold: none where they are gone.
 */
export async function holdPerson(trx: Kysely<unknown>, id: string): Promise<string[]> {
  const rows = await inStoreNames(trx)
    .selectFrom("principals")
    .select("orgId")
    .where("id", "=", id)
    .where("removedAt", "is", null)
    .forNoKeyUpdate()
    .execute();
  return rows.map((row) => row.orgId);
}

/** Holds whoever signs in as this stored subject, whether they are in or have left, until the transaction ends: a deletion running beside waits for it. */
export async function holdSubject(trx: Kysely<unknown>, subject: string): Promise<void> {
  await inStoreNames(trx)
    .selectFrom("principals")
    .select("id")
    .where("subject", "=", subject)
    .forUpdate()
    .execute();
}

/** Whether the account that signed in as this stored subject was deleted, which leaves only a hash of it. */
export async function wasErased(db: Kysely<unknown>, subject: string): Promise<boolean> {
  const row = await inStoreNames(db)
    .selectFrom("principals")
    .select("id")
    .where("subject", "=", erasedSubject(subject))
    .limit(1)
    .executeTakeFirst();
  return row !== undefined;
}

/**
 * When the person last moved out of an organization, while the one they are in now is one nobody
 * else has ever had a row in: the places the store puts a person alone are an organization made
 * for somebody's first sign-in and the one a leaving or a removal makes (`leaveIn`), and every way
 * into a team gives it a row of its administrator's, living or left (`arriveIn`). So whoever has
 * moved on to a team, or whose own organization has since had somebody else in it, is told
 * nothing, which the number of people there now cannot say. What they moved out of was a team:
 * the only other way out of an organization, joining a team out of one of their own, ends in
 * an organization that has its administrator's row. Null otherwise.
 */
export async function lastLeftAt(
  db: Kysely<unknown>,
  id: string,
  orgId: string,
): Promise<Date | null> {
  const { rows } = await sql<{ leftAt: Date }>`select p.removed_at as left_at from principals p
    where p.id = ${id} and p.removed_at is not null
      and not exists (select 1 from principals other where other.org_id = ${orgId} and other.id <> ${id})
    order by p.removed_at desc limit 1`.execute(inStoreNames(db));
  return rows[0]?.leftAt ?? null;
}
