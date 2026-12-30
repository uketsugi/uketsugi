import {
  eventBy,
  MemoryMoved,
  SOURCE_CHECK,
  type UnitTarget,
  type UnitWrites,
} from "@uketsugi/core";
import { actorColumns, type Db } from "./codec.ts";
import { SqlUnitFacts } from "./facts.ts";
import { audienceMoved } from "./moved.ts";
import { SqlUnitReview } from "./review.ts";
import { SqlUnitTasks } from "./tasks.ts";

/**
 * The head rows a unit holds: its own audience's first, and the groups' once it has reached them,
 * in the order of the groups' ids: a unit that asks for one out of that order is refused, so that
 * no two units wait for each other. A head row is its audience's write lock and the sequence of
 * its log.
 */
export class Heads {
  private readonly trx: Db;
  private readonly orgId: string;
  private readonly held = new Map<string, { stored: number; last: number }>();

  constructor(trx: Db, orgId: string) {
    this.trx = trx;
    this.orgId = orgId;
  }

  private head(audienceId: string) {
    return this.trx
      .selectFrom("audienceHead")
      .where("orgId", "=", this.orgId)
      .where("audienceId", "=", audienceId);
  }

  /** Locks an audience's head: a second unit that wants it waits here until this one ends. */
  async lock(audienceId: string): Promise<void> {
    if (this.held.has(audienceId)) return;
    const last = [...this.held.keys()].slice(1).at(-1);
    if (last !== undefined && audienceId < last)
      throw new Error("a unit takes the heads of groups in the order of their ids");
    const head = await this.head(audienceId).select("lastSeq").forUpdate().executeTakeFirst();
    if (head === undefined) {
      // The person's own audience moved with them to another organization: the call is refused, not faulted.
      if (await audienceMoved(this.trx, this.orgId, audienceId)) throw new MemoryMoved();
      throw new Error("a unit was opened on an audience that does not exist");
    }
    this.held.set(audienceId, { stored: head.lastSeq, last: head.lastSeq });
  }

  /** Whether the unit holds an audience's head. */
  holds(audienceId: string): boolean {
    return this.held.has(audienceId);
  }

  /** The next sequence of a log this unit holds. */
  next(audienceId: string): number {
    const head = this.held.get(audienceId);
    if (head === undefined) throw new Error("a unit appends only to a log whose head it holds");
    head.last += 1;
    return head.last;
  }

  /** Advances every head the unit appended under. */
  async save(): Promise<void> {
    for (const [audienceId, head] of this.held) {
      if (head.last === head.stored) continue;
      await this.trx
        .updateTable("audienceHead")
        .set({ lastSeq: head.last })
        .where("orgId", "=", this.orgId)
        .where("audienceId", "=", audienceId)
        .execute();
    }
  }
}

/** What a unit writes in one audience whose head it holds. */
export function writesOn(trx: Db, target: UnitTarget, heads: Heads): UnitWrites {
  const { orgId, audienceId, at } = target;
  return {
    audienceId,
    facts: new SqlUnitFacts(trx, target),
    review: new SqlUnitReview(trx, target),
    tasks: new SqlUnitTasks(trx, target),
    async append(event) {
      const seq = heads.next(audienceId);
      const by = actorColumns(event.actor);
      await trx
        .insertInto("events")
        .values({
          orgId,
          audienceId,
          seq,
          at,
          kind: event.kind,
          subject: event.subject,
          session: event.session,
          actorPerson: by.person,
          actorJob: by.job,
          payload: JSON.stringify(event.payload),
        })
        .execute();
      return seq;
    },
    async enqueue(job) {
      const { id, kind, subject, runAfter } = job;
      await trx
        .insertInto("outbox")
        .values({ orgId, audienceId, id, kind, subject, runAfter })
        .execute();
    },
  };
}

/**
 * Raises `source_changed` on a fact whose citation was cut by a move, as `flagCiting` does for a
 * source that was deleted: the flag and its event, written as a unit writes them, in the log of the
 * fact's audience. Nothing is raised again for a fact that has the flag open.
 */
export async function raiseSourceChanged(
  db: Db,
  target: UnitTarget,
  flag: { readonly id: string; readonly factId: string; readonly otherFact: string },
): Promise<void> {
  const heads = new Heads(db, target.orgId);
  await heads.lock(target.audienceId);
  const writes = writesOn(db, target, heads);
  const { otherFact, ...raised } = { ...flag, kind: "source_changed" as const };
  if (!(await writes.review.raiseFlag({ ...raised, raisedBy: SOURCE_CHECK }))) return;
  const by = { actor: SOURCE_CHECK, session: null };
  await writes.append(eventBy(by, "FlagRaised", flag.factId, { ...raised, otherFact }));
  await heads.save();
}
