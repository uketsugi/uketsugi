/**
 * How a write that began before its person moved to another organization (`move.ts`) finds out,
 * and is refused with `MemoryMoved` in place of writing in the old organization or being lost.
 * Three ways, one for each kind of write:
 * - A unit holds the head of the person's own audience exclusively, and finds it gone.
 * - A write that makes a row for the person (a session, a project, a choice) holds that head
 *   shared (`holdPerson`) for its transaction, so a departure waits for it and a later one
 *   finds the head gone.
 * - A write to a session that matches no row asks whether the session is in another
 *   organization now (`sessionMoved`): a session deleted with its project is not.
 */
import { MemoryMoved } from "@uketsugi/core";
import { sql } from "kysely";
import { within, type Db } from "./codec.ts";

/** Holds the head of a person's own audience shared until the transaction ends; refuses when it is not in the organization. */
export async function holdPerson(trx: Db, orgId: string, principalId: string): Promise<void> {
  const held = await sql`select 1 from audience_head h
    join audiences a on a.org_id = h.org_id and a.id = h.audience_id
    where a.org_id = ${orgId} and a.owner_id = ${principalId} and a.kind = 'private'
    for key share of h`.execute(trx);
  if (held.rows.length === 0) throw new MemoryMoved();
}

/**
 * Whether an audience that is not in the organization is in another one because its person
 * moved there: its owner has a row here, the one they left.
 */
export async function audienceMoved(db: Db, orgId: string, audienceId: string): Promise<boolean> {
  const { rows } = await sql`select 1 from audiences a
    join principals p on p.org_id = ${orgId} and p.id = a.owner_id
    where a.id = ${audienceId} and a.org_id <> ${orgId}`.execute(db);
  return rows.length > 0;
}

/** Refuses a write to a session that is not in the organization because its person moved to another. */
export async function refuseIfSessionMoved(db: Db, orgId: string, id: string): Promise<void> {
  const { rows } = await sql`select 1 from sessions s
    join principals p on p.org_id = ${orgId} and p.id = s.principal_id
    where s.id = ${id} and s.org_id <> ${orgId}`.execute(db);
  if (rows.length > 0) throw new MemoryMoved();
}

/** A write of the person's, made while their memory is where it is (`holdPerson`): refused once it has moved. */
export function holding<T>(
  db: Db,
  orgId: string,
  principalId: string,
  write: (trx: Db) => Promise<T>,
): Promise<T> {
  return within(db, async (trx) => {
    await holdPerson(trx, orgId, principalId);
    return write(trx);
  });
}

/**
 * Whether the person has moved on from the organization: their row here is the one they left and
 * they are live in another. A request that names this organization for them is acting on nothing.
 */
export async function movedOn(db: Db, orgId: string, principalId: string): Promise<boolean> {
  const { rows } = await sql`select 1 from principals here
    join principals there on there.id = here.id and there.org_id <> here.org_id
    where here.org_id = ${orgId} and here.id = ${principalId}
      and here.removed_at is not null and there.removed_at is null`.execute(db);
  return rows.length > 0;
}
