/** A person's name: taken in one step with the check that nobody else has it. */
import type { NameChange } from "@uketsugi/core";
import type { Db } from "./codec.ts";

/**
 * The organization's people are locked in the order of their ids, so that renames queue; the name
 * is then given unless `taken` says another of them has it, and that person's name is returned.
 */
export function renameIn(
  db: Db,
  { orgId, principalId, displayName, taken }: NameChange,
): Promise<string | null> {
  return db.transaction().execute(async (trx) => {
    const people = await trx
      .selectFrom("principals")
      .select(["id", "displayName"])
      .where("orgId", "=", orgId)
      .where("removedAt", "is", null)
      .orderBy("id")
      .forUpdate()
      .execute();
    const holder = people.find((one) => one.id !== principalId && taken(one.displayName));
    if (holder !== undefined) return holder.displayName;
    await trx
      .updateTable("principals")
      .set({ displayName })
      .where("orgId", "=", orgId)
      .where("id", "=", principalId)
      .execute();
    return null;
  });
}
