/**
 * A person who is alone in an organization of their own joins the team an invitation is to:
 * everything that is theirs alone moves to that team, as a departure moves it out (`move.ts`), and
 * what they had shared stays where it was, with an organization that has nobody left in it.
 *
 * The locks, in the one order every statement of the store takes them: the head of the person's
 * own audience, then the rows of the two people the join turns on (the person's own and the team's
 * administrator's, in the order of their keys, so that two joins that cross wait for each other
 * and cannot wait for each other's row), then the heads of groups in `inLockOrder`. Under
 * them it is read that the person is live where the caller says, alone, and that the team has an
 * administrator: a link is good only while its team is there. The administrator's row is what an
 * administrator's own joining elsewhere, deletion and handing over change, so a join cannot
 * commit into a team that has lost its administrator.
 */
import { EVERYONE, type Joined, type Joining, type Transaction } from "@uketsugi/core";
import { sql } from "kysely";
import { holdOwn, joinEveryone, lockHeadsAcross } from "./audiences.ts";
import { live, toBytes, type Db } from "./codec.ts";
import { holdSessions, inMove, relocate } from "./move.ts";

interface Row {
  readonly orgId: string;
  readonly id: string;
  readonly displayName: string;
  readonly subject: string;
  readonly administrator: boolean;
}

/** How many times a team's administrator is looked for again when a handing over moved the flag under the lock. */
const ATTEMPTS = 3;

/** The organization the person is live in, or null. */
async function liveIn(db: Db, person: string): Promise<string | null> {
  const found = await sql<{ orgId: string }>`select org_id from principals
    where id = ${person} and removed_at is null`.execute(db);
  return found.rows[0]?.orgId ?? null;
}

/**
 * The person's row and the team's administrator's, locked in the order of their keys. The
 * administrator is read again when the flag moved while this waited.
 */
async function lockRows(
  db: Db,
  from: string,
  person: string,
  to: string,
): Promise<{ me: Row | undefined; administrator: Row | undefined }> {
  let found: Row[] = [];
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    found = (
      await sql<Row>`select org_id, id, display_name, subject, administrator from principals
        where (org_id = ${from} and id = ${person} and removed_at is null)
          or (org_id = ${to} and administrator and removed_at is null)
        order by org_id, id for update`.execute(db)
    ).rows;
    if (found.some((row) => row.orgId === to)) break;
  }
  return {
    me: found.find((row) => row.orgId === from && row.id === person),
    administrator: found.find((row) => row.orgId === to),
  };
}

/** What stops the person's joining that the rows say: another team, a team of their own, or nothing. */
async function standing(db: Db, from: string, me: Row): Promise<Joined | null> {
  const others = await sql<{ id: string; displayName: string; administrator: boolean }>`
    select id, display_name, administrator from principals
    where org_id = ${from} and removed_at is null and id <> ${me.id}`.execute(db);
  if (!me.administrator) {
    const leader = others.rows.find((row) => row.administrator);
    return { outcome: "member", administrator: leader?.displayName ?? "" };
  }
  return others.rows.length === 0 ? null : { outcome: "runs", others: others.rows.length };
}

/** How many people are live in the organization. */
async function peopleIn(db: Db, orgId: string): Promise<number> {
  const counted = await sql<{ n: number }>`select count(*)::int as n from principals
    where org_id = ${orgId} and removed_at is null`.execute(db);
  return counted.rows[0]?.n ?? 0;
}

/** The name of a person of the team that the joiner's would be taken for, or null. */
async function holderOf(db: Db, joining: Joining, to: string): Promise<string | null> {
  const people = await sql<{ displayName: string }>`select display_name from principals
    where org_id = ${to} and id <> ${joining.principalId} and removed_at is null`.execute(db);
  return people.rows.find((row) => joining.taken(row.displayName))?.displayName ?? null;
}

/** The person lives in the team from now on: a row made, or the one they left on returning given back. */
async function arriveIn(db: Db, joining: Joining, to: string, subject: string): Promise<void> {
  const { principalId, name, everyoneId } = joining;
  await sql`insert into principals (org_id, id, display_name, subject, administrator)
    values (${to}, ${principalId}, ${name}, ${subject}, false)
    on conflict (org_id, id) do update
    set display_name = ${name}, subject = ${subject}, administrator = false, removed_at = null`.execute(
    db,
  );
  await joinEveryone(db, to, everyoneId, principalId);
}

/** What is read under the locks, and found to allow the join. */
interface Ready {
  readonly to: string;
  readonly audience: string;
  readonly me: Row;
}

/** The answer when the person is not where the caller said: in the team already, or somewhere else. */
async function whereTo(db: Db, person: string, to: string): Promise<Joined> {
  return { outcome: (await liveIn(db, person)) === to ? "already" : "moved" };
}

/** What an edition's hook is handed to read through, in place of a connection of its own: the join's transaction, closed to all but the edition that knows the store. */
const handle = (db: Db): Transaction => db as unknown as Transaction;

/**
 * What the link and the team say against the join, under the locks: the link is not one, was used
 * or has expired; the edition does not hold its inviter; a teammate has the name; or the team has
 * no seat. Every refusal that does not depend on the person's shares comes before the shares are
 * asked about: a caller brings them home only when nothing else stands in the way.
 */
async function linkRefusal(
  db: Db,
  joining: Joining,
  to: string,
  administrator: Row,
): Promise<Joined | null> {
  const claim = await sql<{
    usedAt: Date | null;
    expiresAt: Date;
    createdBy: string;
  }>`select used_at, expires_at, created_by from invitations
    where token_hash = ${toBytes(joining.tokenHash)}`.execute(db);
  const link = claim.rows[0];
  if (link === undefined) return { outcome: "gone" };
  // Asked with every lock of the move held: an inviter the edition has cut off since is not one.
  if (
    joining.holds &&
    !(await joining.holds({ orgId: to, principalId: link.createdBy }, handle(db)))
  ) {
    return { outcome: "gone" };
  }
  if (link.usedAt !== null) return { outcome: "used" };
  if (link.expiresAt.getTime() <= joining.at.getTime()) return { outcome: "expired" };
  const holder = await holderOf(db, joining, to);
  if (holder !== null) return { outcome: "named", holder };
  // The administrator's row is locked, so the people counted are the ones this join joins.
  if (
    joining.seat &&
    !(await joining.seat({ orgId: to, people: await peopleIn(db, to) }, handle(db)))
  ) {
    return { outcome: "full", administrator: administrator.displayName };
  }
  return null;
}

/**
 * Takes the locks and reads, under them, everything that decides the join: the answer that refuses
 * it, or what it needs to go on.
 */
async function ready(db: Db, joining: Joining): Promise<Joined | Ready> {
  const { orgId: from, principalId, tokenHash } = joining;
  const invitation = await sql<{ orgId: string }>`select org_id from invitations
    where token_hash = ${toBytes(tokenHash)}`.execute(db);
  const to = invitation.rows[0]?.orgId;
  if (to === undefined) return { outcome: "gone" };
  if (to === from) return whereTo(db, principalId, to);
  const audience = await holdOwn(db, from, principalId);
  if (audience === undefined) return whereTo(db, principalId, to);
  const { me, administrator } = await lockRows(db, from, principalId, to);
  if (me === undefined) return whereTo(db, principalId, to);
  // Where the person stands comes first: a team of theirs that took somebody in while they were
  // pressing another's link is what they are told, whether or not that link is still good.
  const refused = await standing(db, from, me);
  if (refused !== null) return refused;
  if (administrator === undefined) return { outcome: "gone" };
  const refusal = await linkRefusal(db, joining, to, administrator);
  if (refusal !== null) return refusal;
  const shared = await sql`select 1 from project_choices
    where org_id = ${from} and principal_id = ${principalId} and audience_id is not null`.execute(
    db,
  );
  if (shared.rows.length > 0) return { outcome: "shared" };
  return { to, audience, me };
}

/**
 * The person's joining. "joined" once they are live in the team; every other answer changed
 * nothing: `already` (they are in it), `moved` (they were not where the caller said), `gone`,
 * `used`, `expired`, `member`, `runs`, `shared` (a project of theirs is shared with a group, which
 * the caller brings home first), `named` and `full` (the edition says the team has no seat).
 */
export async function joinIn(db: Db, joining: Joining): Promise<Joined> {
  const { orgId: from, principalId, at } = joining;
  return inMove(db, async (trx) => {
    const found = await ready(trx, joining);
    if ("outcome" in found) return found;
    const { to, audience, me } = found;
    await holdSessions(trx, from, principalId);
    const person = { id: principalId, audience };
    await relocate(
      trx,
      { from, to, person, at, id: joining.id },
      (groups) => lockGroupsOf(trx, from, to, groups),
      () => arriveIn(trx, joining, to, me.subject),
    );
    await sql`update invitations set used_at = ${at}
      where token_hash = ${toBytes(joining.tokenHash)}`.execute(trx);
    await joining.joined?.({ from, to, principalId, at }, handle(trx));
    return { outcome: "joined" };
  });
}

/** The heads of the person's own groups and of the team's `everyone`, in the order of their ids. */
async function lockGroupsOf(
  db: Db,
  from: string,
  to: string,
  groups: readonly string[],
): Promise<void> {
  const target = await sql<{ id: string }>`select id from audiences
    where org_id = ${to} and kind = 'group' and name = ${EVERYONE}`.execute(db);
  const ours = groups.map((id) => ({ org: from, id }));
  const theirs = target.rows.map((row) => ({ org: to, id: row.id }));
  await lockHeadsAcross(db, [...ours, ...theirs]);
}

/** The facts in the organization's groups that a person who has left wrote and that the person can read now. */
export async function unreadableIn(db: Db, orgId: string, person: string): Promise<number> {
  const counted = await sql<{ n: number }>`select count(*)::int as n from facts f
    join audiences a on a.org_id = f.org_id and a.id = f.audience_id and a.kind = 'group'
    join audience_members m on m.org_id = a.org_id and m.audience_id = a.id and m.principal_id = ${person}
    join principals p on p.org_id = f.org_id and p.id = f.author
    where f.org_id = ${orgId} and ${live("f")} and p.removed_at is not null
      and p.id <> ${person}`.execute(db);
  return counted.rows[0]?.n ?? 0;
}
