import type {
  AccountHoldings,
  Choice,
  Group,
  NewGroupProject,
  Caller,
  PersonProject,
  Project,
  ProjectHoldings,
  ProjectRef,
  ProjectsRepo,
  ReadScope,
} from "@uketsugi/core";
import { sql, type Insertable } from "kysely";
import { groupOwnerKey } from "./group-owner.ts";
import { authoredIn, holdingsIn, tasksThatStay } from "./forget.ts";
import { inByteOrder, Repo, type Db } from "./codec.ts";
import type { Database } from "./schema.ts";
import { holding } from "./moved.ts";
import { didSomething } from "./session-rows.ts";

/** Inserts a project unless its key is taken; what it reports says whether it was. */
const insertProject = (db: Db, row: Insertable<Database["projects"]>) =>
  db
    .insertInto("projects")
    .values(row)
    .onConflict((conflict) => conflict.columns(["orgId", "key"]).doNothing())
    .executeTakeFirst();

/** The first part of the keys of each group that has a project, by the group's id. */
async function ownersIn(db: Db, orgId: string): Promise<Map<string, string>> {
  const rows = await db
    .selectFrom("projects")
    .select(["groupId", sql<string>`split_part(key, '/', 1)`.as("owner")])
    .where("orgId", "=", orgId)
    .where("groupId", "is not", null)
    .execute();
  return new Map(rows.flatMap((row) => (row.groupId === null ? [] : [[row.groupId, row.owner]])));
}

/** An organization's projects, each known by its key, and each person's choice for theirs. */
export class SqlProjects extends Repo implements ProjectsRepo {
  holdings(scope: ReadScope, person: string, project: string): Promise<ProjectHoldings> {
    return holdingsIn(this.db, scope, person, project);
  }

  tasksThatStay(scope: ReadScope, person: string, project: string, at: Date): Promise<number> {
    return tasksThatStay(this.db, scope, person, project, at);
  }

  authored(scope: ReadScope, person: string): Promise<AccountHoldings> {
    return authoredIn(this.db, scope, person);
  }

  private of(orgId: string) {
    return this.db
      .selectFrom("projects")
      .select(["orgId", "key", "kind", "groupId", "name", "about"])
      .where("orgId", "=", orgId);
  }

  async find(orgId: string, key: string): Promise<Project | null> {
    return (await this.of(orgId).where("key", "=", key).executeTakeFirst()) ?? null;
  }

  async ensure(orgId: string, principalId: string, ref: ProjectRef): Promise<Project> {
    const known = await this.find(orgId, ref.key);
    if (known !== null) return known;
    const row = { orgId, key: ref.key, kind: ref.kind, groupId: null, name: null, about: null };
    await holding(this.db, orgId, principalId, (trx) => insertProject(trx, row));
    const stored = await this.find(orgId, ref.key);
    if (stored === null) throw new Error(`the project ${ref.key} could not be created`);
    return stored;
  }

  async createForGroup(
    { orgId, principalId }: Pick<Caller, "orgId" | "principalId">,
    { group, owner, slug, name, about }: NewGroupProject,
  ): Promise<Project | "taken" | "no_owner"> {
    const key = await holding(this.db, orgId, principalId, async (trx) => {
      // Owners are allotted one at a time in an organization, so that no two groups get one.
      await sql`select pg_advisory_xact_lock(hashtext(${`owners ${orgId}`}))`.execute(trx);
      const owners = await ownersIn(trx, orgId);
      const part =
        owners.get(group.id) ?? groupOwnerKey(owner ?? group.name, new Set(owners.values()));
      if (part === null) return "no_owner";
      const made = `${part}/${slug}`;
      const row = { orgId, key: made, kind: "named", groupId: group.id, name, about } as const;
      const inserted = await insertProject(trx, row);
      return Number(inserted.numInsertedOrUpdatedRows ?? 0) === 0 ? "taken" : made;
    });
    if (key === "no_owner" || key === "taken") return key;
    return (await this.find(orgId, key)) ?? "taken";
  }

  async ownerParts(orgId: string, groups: readonly Group[]): Promise<Map<string, string | null>> {
    const owners = await ownersIn(this.db, orgId);
    const taken = new Set(owners.values());
    const parts = new Map<string, string | null>();
    for (const group of [...groups].sort((a, b) => a.id.localeCompare(b.id))) {
      const part = owners.get(group.id) ?? groupOwnerKey(group.name, taken);
      if (part !== null) taken.add(part);
      parts.set(group.id, part);
    }
    return parts;
  }

  async listOf(orgId: string, principalId: string): Promise<PersonProject[]> {
    const rows = await this.db
      .selectFrom("projects as p")
      .leftJoin("projectChoices as c", (join) =>
        join
          .onRef("c.orgId", "=", "p.orgId")
          .onRef("c.project", "=", "p.key")
          .on("c.principalId", "=", principalId),
      )
      .select(["p.orgId", "p.key", "p.kind", "p.groupId", "p.name", "p.about"])
      .select(["c.principalId as chosenBy", "c.audienceId", "c.displayName"])
      .where("p.orgId", "=", orgId)
      .where((eb) =>
        eb.or([
          eb("c.principalId", "is not", null),
          // A group's project is its people's, whether or not they have chosen anything in it.
          eb.exists(
            eb
              .selectFrom("audienceMembers as m")
              .select("m.audienceId")
              .whereRef("m.orgId", "=", "p.orgId")
              .whereRef("m.audienceId", "=", "p.groupId")
              .where("m.principalId", "=", principalId),
          ),
          // A folder's project is its person's once they chose it, which a write does: a
          // session that only searched there leaves nothing on the list.
          eb.and([
            eb("p.kind", "<>", "path"),
            eb.exists(
              eb
                .selectFrom("sessions as s")
                .select("s.id")
                .whereRef("s.orgId", "=", "p.orgId")
                .whereRef("s.project", "=", "p.key")
                .where("s.principalId", "=", principalId)
                .where(didSomething("s")),
            ),
          ]),
        ]),
      )
      .orderBy(inByteOrder("p.key"))
      .execute();
    return rows.map(({ chosenBy, audienceId, displayName, ...project }) => ({
      ...project,
      choice: chosenBy === null ? null : { groupId: audienceId },
      displayName: displayName ?? project.name,
    }));
  }

  async nameFor(orgId: string, principalId: string, name: string): Promise<string | null> {
    const row = await this.db
      .selectFrom("projectNames")
      .select("project")
      .where("orgId", "=", orgId)
      .where("principalId", "=", principalId)
      .where("name", "=", name)
      .executeTakeFirst();
    return row?.project ?? null;
  }

  async otherNames(orgId: string, principalId: string): Promise<Map<string, string[]>> {
    const rows = await this.db
      .selectFrom("projectNames")
      .select(["project", "name"])
      .where("orgId", "=", orgId)
      .where("principalId", "=", principalId)
      .orderBy(inByteOrder("name"))
      .execute();
    const names = new Map<string, string[]>();
    for (const { project, name } of rows) names.set(project, [...(names.get(project) ?? []), name]);
    return names;
  }

  async choice(orgId: string, principalId: string, project: string): Promise<Choice | null> {
    const row = await this.db
      .selectFrom("projectChoices")
      .select("audienceId")
      .where("orgId", "=", orgId)
      .where("principalId", "=", principalId)
      .where("project", "=", project)
      .executeTakeFirst();
    return row === undefined ? null : { groupId: row.audienceId };
  }

  async choicesAmong(person: { orgId: string; principalId: string }, keys: readonly string[]) {
    const { orgId, principalId } = person;
    if (keys.length === 0) return new Map<string, Choice>();
    const rows = await this.db
      .selectFrom("projectChoices")
      .select(["project", "audienceId"])
      .where("orgId", "=", orgId)
      .where("principalId", "=", principalId)
      .where("project", "in", [...keys])
      .execute();
    return new Map(rows.map((row) => [row.project, { groupId: row.audienceId }]));
  }

  async choose(
    orgId: string,
    principalId: string,
    project: string,
    group: string | null,
    displayName?: string,
  ): Promise<void> {
    const named = displayName === undefined ? {} : { displayName };
    await holding(this.db, orgId, principalId, (trx) =>
      trx
        .insertInto("projectChoices")
        .values({ orgId, principalId, project, audienceId: group, ...named })
        .onConflict((conflict) =>
          conflict
            .columns(["orgId", "principalId", "project"])
            .doUpdateSet({ audienceId: group, ...named }),
        )
        .execute(),
    );
  }
}
