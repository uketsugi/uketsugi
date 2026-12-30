/**
 * Removing a person, and what an account's deletion takes that no project's deletion reaches, and what it leaves. The
 * person's row stays, as a removed person's does, so that their subject is still refused, but it
 * holds only a hash of the subject and a name that names nobody.
 */
import { createHash } from "node:crypto";
import { MemoryMoved, type ErasedAccount, type LeftTeam } from "@uketsugi/core";
import { sql, type Kysely } from "kysely";
import { groupIdsOf, groupRows, lockHeads, lockHeadsAcross } from "./audiences.ts";
import { endCredentials } from "./credentials.ts";
import type { Db } from "./codec.ts";
import type { StoreExtension } from "./extension.ts";
import { deleteSessions, dropIfUnheld, forgetAuthored } from "./forget.ts";
import { movedOn } from "./moved.ts";

/** What the name of an account that was deleted reads as, wherever a name is shown. */
export const DELETED_NAME = "deleted account";

/** What an erased account's row holds in place of its subject: a hash, in a form no subject has. */
export function erasedSubject(subject: string): string {
  return `erased:${createHash("sha256").update(subject).digest("hex")}`;
}

/** Takes the heads of the person's own audiences in an organization: the first lock of every write of theirs. */
export async function lockOwnHeads(db: Db, orgId: string, id: string): Promise<void> {
  const own = await db
    .selectFrom("audiences")
    .select("id")
    .where("orgId", "=", orgId)
    .where("ownerId", "=", id)
    .execute();
  await lockHeads(
    db,
    orgId,
    own.map((audience) => audience.id),
  );
}

/**
 * Whether the person is the administrator of an organization that has other people, read under
 * their row's lock: an account is not deleted then, whatever was read before the lock.
 */
export async function runsATeam(db: Db, orgId: string, id: string): Promise<boolean> {
  const row = await db
    .selectFrom("principals")
    .select("administrator")
    .where("orgId", "=", orgId)
    .where("id", "=", id)
    .forUpdate()
    .executeTakeFirst();
  if (row?.administrator !== true) return false;
  const others = await db
    .selectFrom("principals")
    .select("id")
    .where("orgId", "=", orgId)
    .where("id", "<>", id)
    .where("removedAt", "is", null)
    .limit(1)
    .execute();
  return others.length > 0;
}

/**
 * Under the head of the person's own audience (`lockOwnHeads`): deletes whatever they wrote that
 * is still anywhere (a record in a group they have left, a write that came after their projects
 * were deleted), what they wrote on other people's records, what no project holds, and their
 * credentials, then replaces the name. The subject is replaced by its hash in the organization
 * they are live in; in one they have left it is a mark of the departure, and stays.
 */
export async function eraseResidue(
  db: Db,
  orgId: string,
  id: string,
  live: boolean,
): Promise<ErasedAccount> {
  const { facts, tasks } = await forgetAuthored(db, orgId, id);
  await db
    .deleteFrom("confirmations")
    .where("orgId", "=", orgId)
    .where("person", "=", id)
    .execute();
  await db.deleteFrom("taskNotes").where("orgId", "=", orgId).where("author", "=", id).execute();
  // What the person's sessions cost still counts for their organization, with no name to it.
  await db
    .updateTable("modelSpend")
    .set({ principalId: null })
    .where("orgId", "=", orgId)
    .where("principalId", "=", id)
    .execute();
  const { rows: held } = await sql<{ project: string }>`select project from sessions
    where org_id = ${orgId} and principal_id = ${id}
    union select project from project_choices where org_id = ${orgId} and principal_id = ${id}
    union select project from project_names where org_id = ${orgId} and principal_id = ${id}`.execute(
    db,
  );
  const sessions = await deleteSessions(db, orgId, id);
  for (const table of ["projectChoices", "projectNames"] as const) {
    await db.deleteFrom(table).where("orgId", "=", orgId).where("principalId", "=", id).execute();
  }
  // A project nobody else holds is not left behind to say that it was there.
  await dropIfUnheld(
    db,
    orgId,
    held.map((row) => row.project),
  );
  const credentials = await db
    .deleteFrom("credentials")
    .where("orgId", "=", orgId)
    .where("principalId", "=", id)
    .executeTakeFirst();
  const subject = await subjectOf(db, orgId, id);
  await db
    .updateTable("principals")
    .set({ displayName: DELETED_NAME, subject: live ? erasedSubject(subject) : subject })
    .where("orgId", "=", orgId)
    .where("id", "=", id)
    .execute();
  return {
    credentials: Number(credentials.numDeletedRows),
    facts,
    tasks,
    sessions,
  };
}

/** The person leaves their organization's people and its groups, and their credentials end; 0 when they had left already. */
export async function removeIn(trx: Db, orgId: string, id: string, at: Date): Promise<number> {
  const gone = await trx
    .updateTable("principals")
    .set({ removedAt: at })
    .where("orgId", "=", orgId)
    .where("id", "=", id)
    .where("removedAt", "is", null)
    .executeTakeFirst();
  if (gone.numUpdatedRows === 0n) return 0;
  await lockHeads(trx, orgId, await groupIdsOf(trx, orgId, id));
  await trx
    .deleteFrom("audienceMembers")
    .where("orgId", "=", orgId)
    .where("principalId", "=", id)
    .execute();
  return endCredentials(trx, orgId, id, at);
}

/** The subject a person's row holds before it is erased. */
async function subjectOf(db: Db, orgId: string, id: string): Promise<string> {
  const row = await db
    .selectFrom("principals")
    .select("subject")
    .where("orgId", "=", orgId)
    .where("id", "=", id)
    .executeTakeFirstOrThrow();
  return row.subject;
}

/**
 * Ends an account in one transaction, under the heads and the row in the order of `move.ts`: the
 * organization the person is live in, and then every team they have left, where what they wrote
 * is deleted too, with their name. Null when they run a team that has other people.
 */
export async function eraseAccountIn(
  trx: Db,
  extension: StoreExtension | undefined,
  orgId: string,
  id: string,
  at: Date,
): Promise<ErasedAccount | null> {
  await lockOwnHeads(trx, orgId, id);
  const subject = await subjectOf(trx, orgId, id);
  // A request that names where the person was, once they have left it, deletes nothing there: it is refused.
  if (await movedOn(trx, orgId, id)) throw new MemoryMoved();
  if (await runsATeam(trx, orgId, id)) return null;
  // What they wrote in a team they left is deleted under the groups' heads, as any write there is
  // made, so that a member's write at the same moment waits for it or finds it done. Every head
  // is taken here, in one list by id as a join takes them: a second deletion of someone who left
  // the same teams in the other order cannot hold one a first is waiting for.
  const teams = await leftTeamsIn(trx, id, orgId);
  const heads = (await groupIdsOf(trx, orgId, id)).map((group) => ({ org: orgId, id: group }));
  for (const team of teams) {
    for (const group of await groupRows(trx, team.orgId).execute())
      heads.push({ org: team.orgId, id: group.id });
  }
  await lockHeadsAcross(trx, heads);
  await removeIn(trx, orgId, id, at);
  let erased = await eraseResidue(trx, orgId, id, true);
  await extension?.erasing?.(trx as Kysely<unknown>, orgId, id, subject);
  for (const left of teams) {
    const there = await eraseResidue(trx, left.orgId, id, false);
    await extension?.erasing?.(trx as Kysely<unknown>, left.orgId, id, subject);
    erased = {
      ...erased,
      facts: erased.facts + there.facts,
      tasks: erased.tasks + there.tasks,
      sessions: erased.sessions + there.sessions,
    };
  }
  return erased;
}

/**
 * The organizations other than `except` that hold a row of the person, whom they have left, oldest
 * first. `teams` leaves out an organization the person was alone in, which is not a team they left.
 */
export function leftTeamsIn(
  db: Db,
  principalId: string,
  except: string,
  teams = false,
): Promise<LeftTeam[]> {
  return db
    .selectFrom("principals as p")
    .select(["p.orgId", "p.removedAt as leftAt"])
    .where("p.id", "=", principalId)
    .where("p.orgId", "<>", except)
    .where("p.removedAt", "is not", null)
    .$if(teams, (query) =>
      query.where((eb) =>
        eb.exists(
          eb
            .selectFrom("principals as other")
            .select("other.id")
            .whereRef("other.orgId", "=", "p.orgId")
            .whereRef("other.id", "<>", "p.id"),
        ),
      ),
    )
    .orderBy("p.removedAt")
    .orderBy("p.orgId")
    .$castTo<LeftTeam>()
    .execute();
}
