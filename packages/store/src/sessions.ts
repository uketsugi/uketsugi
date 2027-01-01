/**
 * Inferred sessions, each with its note, the turns its hook left for a model to read and what a
 * model's reading of it came to: the directory records behind session inference, the brief's
 * "previous session", Activity and the model step. A session write takes no audience lock and
 * writes no event.
 */
import {
  type AnsweredTurn,
  MOST_TURNS_KEPT,
  type ActivityRow,
  type KeptWords,
  type DigestFailure,
  type ModelTokens,
  type Session,
  type SessionKey,
  type SessionMark,
  type SessionNote,
  type SessionsRepo,
  type Spent,
  type Turn,
} from "@uketsugi/core";
import { sql, type Kysely, type Selectable, type UpdateObject } from "kysely";
import { ExtendedRepo, inByteOrder, uuidsOf, type Db } from "./codec.ts";
import { codeOf, holding, refuseIfSessionMoved } from "./moved.ts";
import { COLUMNS, didSomething, noteColumns, toSession } from "./session-rows.ts";
import type { Database } from "./schema.ts";

/** A violation of a foreign key: what a row for a session that moved away runs into. */
function isForeignKeyViolation(error: unknown): boolean {
  return codeOf(error) === "23503";
}

export class SqlSessions extends ExtendedRepo implements SessionsRepo {
  /** One person's sessions, with no column chosen yet. */
  private mine(orgId: string, principalId: string, db: Db = this.db) {
    return db
      .selectFrom("sessions")
      .where("orgId", "=", orgId)
      .where("principalId", "=", principalId);
  }

  /** One person's sessions. */
  private of(orgId: string, principalId: string) {
    return this.mine(orgId, principalId).select(COLUMNS);
  }

  latestOf(key: SessionKey): Promise<Session | null> {
    return this.newest(
      this.of(key.orgId, key.principalId)
        .where("clientName", "=", key.clientName)
        .where("conversationId", "is not distinct from", key.conversationId)
        .where("project", "is not distinct from", key.project),
    );
  }

  // What a model's reading of a session came to is written by a reading alone: a session opens
  // unread, at no cost.
  async open(session: Session): Promise<void> {
    await holding(this.db, session.orgId, session.principalId, async (trx) => {
      await this.extension?.beginning?.(trx as Kysely<unknown>, session);
      await trx
        .insertInto("sessions")
        .values({
          orgId: session.orgId,
          id: session.id,
          principalId: session.principalId,
          displayId: session.displayId,
          clientName: session.clientName,
          clientVersion: session.clientVersion,
          conversationId: session.conversationId,
          project: session.project,
          firstCallAt: session.firstCallAt,
          lastCallAt: session.lastCallAt,
          lastSearchAt: session.lastSearchAt,
          lastPublishAt: session.lastPublishAt,
          refusedCalls: session.refusedCalls,
          calls: session.calls,
          briefedAt: session.briefedAt,
          ...noteColumns(session.note),
        })
        .execute();
    });
  }

  /** An update of one session, on the store's connection or in a transaction. */
  private one(orgId: string, id: string, db: Db = this.db) {
    return db.updateTable("sessions").where("orgId", "=", orgId).where("id", "=", id);
  }

  /**
   * Changes one session. A session that is not there is left alone, as it always was, unless it
   * moved with its person to another organization: that is refused (`moved.ts`).
   */
  private async write(
    orgId: string,
    id: string,
    change: UpdateObject<Database, "sessions", "sessions">,
    db: Db = this.db,
  ): Promise<void> {
    const done = await this.one(orgId, id, db).set(change).executeTakeFirst();
    if (done.numUpdatedRows === 0n) await refuseIfSessionMoved(db, orgId, id);
  }

  /** A turn's write, whose row names the session by a key that fails once the session has moved away. */
  private async turnWrite<T>(orgId: string, sessionId: string, work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (isForeignKeyViolation(error)) await refuseIfSessionMoved(this.db, orgId, sessionId);
      throw error;
    }
  }

  async touch(
    orgId: string,
    id: string,
    at: Date,
    mark: SessionMark,
    version: string | null,
  ): Promise<void> {
    await this.write(orgId, id, {
      lastCallAt: at,
      clientVersion: sql<string | null>`coalesce(client_version, ${version})`,
      ...(mark === "search" ? { lastSearchAt: at } : {}),
      ...(mark === "publish" ? { lastPublishAt: at } : {}),
      ...(mark === "refused"
        ? { refusedCalls: sql<number>`refused_calls + 1` }
        : { calls: sql<number>`calls + 1` }),
    });
  }

  async setBriefed(orgId: string, id: string, at: Date | null): Promise<void> {
    await this.write(orgId, id, { briefedAt: at });
  }

  async setNote(orgId: string, id: string, note: SessionNote): Promise<void> {
    await this.write(orgId, id, noteColumns(note));
  }

  async clearNote(orgId: string, id: string): Promise<void> {
    await this.deleteTurns(this.db, orgId, id).execute();
    await this.write(orgId, id, noteColumns(null));
  }

  async activity(orgId: string, principalId: string, since: Date): Promise<ActivityRow[]> {
    return this.db
      .selectFrom("sessions")
      .select((eb) => [
        "clientName",
        "clientVersion",
        eb.fn.countAll<number>().as("sessions"),
        eb.fn.count<number>("lastSearchAt").as("searched"),
        eb.fn.count<number>("lastPublishAt").as("published"),
        sql<number>`count(*) filter (where refused_calls > 0)`.as("refused"),
      ])
      .where("orgId", "=", orgId)
      .where("principalId", "=", principalId)
      .where("lastCallAt", ">=", since)
      .where(didSomething("sessions"))
      .groupBy(["clientName", "clientVersion"])
      .orderBy(inByteOrder("clientName"))
      .orderBy(inByteOrder("clientVersion"))
      .execute();
  }

  /** The one of some sessions with the most recent call. */
  private async newest(rows: ReturnType<SqlSessions["of"]>): Promise<Session | null> {
    const row = await rows.orderBy("lastCallAt", "desc").orderBy("id", "desc").executeTakeFirst();
    return row === undefined ? null : toSession(row);
  }

  latest(orgId: string, principalId: string, project: string): Promise<Session | null> {
    return this.newest(this.of(orgId, principalId).where("project", "=", project));
  }

  async previous(
    orgId: string,
    principalId: string,
    project: string,
    session: string,
  ): Promise<Session | null> {
    // By its last word: a note is written as each turn ends, long after the session's last call.
    const row = await this.of(orgId, principalId)
      .where("project", "=", project)
      .where("id", "<>", session)
      .where(didSomething("sessions"))
      .orderBy(sql`greatest(last_call_at, note_at)`, "desc")
      .orderBy("id", "desc")
      .executeTakeFirst();
    return row === undefined ? null : toSession(row);
  }

  latestIn(
    orgId: string,
    principalId: string,
    clientName: string,
    conversationId: string,
  ): Promise<Session | null> {
    return this.newest(
      this.of(orgId, principalId)
        .where("clientName", "=", clientName)
        .where("conversationId", "=", conversationId)
        .where("project", "is not", null),
    );
  }

  async recent(
    orgId: string,
    principalId: string,
    limit: number,
    since = new Date(0),
  ): Promise<Session[]> {
    const rows = await this.of(orgId, principalId)
      .where(didSomething("sessions"))
      .where((eb) =>
        eb.or([
          eb("lastCallAt", ">=", since),
          ...(["digestFailure", "digestWaiting"] as const).map((c) => eb(c, "is not", null)),
        ]),
      )
      .orderBy("lastCallAt", "desc")
      .orderBy("id", "desc")
      .limit(limit)
      .execute();
    return rows.map(toSession);
  }

  async noted(orgId: string, principalId: string, limit?: number): Promise<Session[]> {
    const rows = await this.of(orgId, principalId)
      .where("noteText", "<>", "")
      .orderBy("noteAt", "desc")
      .orderBy("id", "desc")
      .$if(limit !== undefined, (query) => query.limit(limit ?? 0))
      .execute();
    return rows.map(toSession);
  }

  async kept(orgId: string, principalId: string, db: Db = this.db): Promise<KeptWords> {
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

  async clearNotes(orgId: string, principalId: string): Promise<KeptWords> {
    return this.db.transaction().execute(async (trx) => {
      const was = await this.kept(orgId, principalId, trx);
      await sql`delete from session_turns where org_id = ${orgId} and session_id in (
        select id from sessions where org_id = ${orgId} and principal_id = ${principalId})`.execute(
        trx,
      );
      await sql`update sessions set note_text = null, note_final = null, note_at = null
        where org_id = ${orgId} and principal_id = ${principalId}`.execute(trx);
      return was;
    });
  }

  async byIds(orgId: string, ids: readonly string[]): Promise<Session[]> {
    const wanted = uuidsOf(ids);
    if (wanted.length === 0) return [];
    const rows = await this.db
      .selectFrom("sessions")
      .select(COLUMNS)
      .where("orgId", "=", orgId)
      .where("id", "in", wanted)
      .execute();
    return rows.map(toSession);
  }

  async addTurn(orgId: string, sessionId: string, turn: Turn): Promise<void> {
    const { id, request, answer, at } = turn;
    await this.turnWrite(orgId, sessionId, () =>
      this.keepTurn(this.db, { orgId, sessionId, id, request, answer, at }),
    );
  }

  /** One statement: the turn's row is kept only while the session holds fewer than `MOST_TURNS_KEPT`. */
  private async keepTurn(db: Db, turn: Selectable<Database["sessionTurns"]>): Promise<void> {
    const { orgId, sessionId, id, request, answer, at } = turn;
    await sql`
      insert into session_turns (org_id, session_id, id, request, answer, at)
      select ${orgId}, ${sessionId}, ${id}, ${request}, ${answer}, ${at}
      where (select count(*) from session_turns
             where org_id = ${orgId} and session_id = ${sessionId}) < ${MOST_TURNS_KEPT}`.execute(
      db,
    );
  }

  async answerTurn(orgId: string, sessionId: string, answered: AnsweredTurn): Promise<string> {
    const { id, answer, at } = answered;
    return this.turnWrite(orgId, sessionId, () =>
      this.db.transaction().execute(async (trx) => {
        const open = await sql<{ id: string }>`
        update session_turns set answer = ${answer}, at = ${at}
        where org_id = ${orgId} and session_id = ${sessionId} and id = (
          select id from session_turns
          where org_id = ${orgId} and session_id = ${sessionId} and answer is null
          order by at desc, id desc limit 1)
        returning id`.execute(trx);
        if (open.rows.length > 0) return sessionId;
        // The session has no open question: the answer may be its question's, parted by a pause.
        const parted = await sql<{ sessionId: string }>`
        update session_turns set answer = ${answer}, at = ${at}
        where org_id = ${orgId} and answer is null and (session_id, id) = (
          select t.session_id, t.id from session_turns t
          join sessions s on s.org_id = t.org_id and s.id = t.session_id
          join sessions own on own.org_id = s.org_id and own.principal_id = s.principal_id
            and own.client_name = s.client_name and own.conversation_id = s.conversation_id
            and own.project = s.project
          where own.org_id = ${orgId} and own.id = ${sessionId}
          order by t.at desc, t.id desc limit 1)
        returning session_id as "sessionId"`.execute(trx);
        if (parted.rows[0] !== undefined) return parted.rows[0].sessionId;
        await this.keepTurn(trx, { orgId, sessionId, id, request: null, answer, at });
        return sessionId;
      }),
    );
  }

  /** A deletion of one session's turns. */
  private deleteTurns(db: Db, orgId: string, sessionId: string) {
    return db
      .deleteFrom("sessionTurns")
      .where("orgId", "=", orgId)
      .where("sessionId", "=", sessionId);
  }

  async turns(orgId: string, sessionId: string): Promise<Turn[]> {
    return this.db
      .selectFrom("sessionTurns")
      .select(["id", "request", "answer", "at"])
      .where("orgId", "=", orgId)
      .where("sessionId", "=", sessionId)
      .orderBy("at")
      .orderBy("id")
      .execute();
  }

  async dropTurns(orgId: string, sessionId: string): Promise<void> {
    await this.deleteTurns(this.db, orgId, sessionId).execute();
  }

  async digested(
    orgId: string,
    id: string,
    read: { at: Date; turns: readonly string[]; picks?: readonly string[] },
  ): Promise<void> {
    const turns = uuidsOf(read.turns);
    const picks = read.picks === undefined ? {} : { briefPicks: JSON.stringify(read.picks) };
    await this.db.transaction().execute(async (trx) => {
      if (turns.length > 0) {
        await this.deleteTurns(trx, orgId, id).where("id", "in", turns).execute();
      }
      await this.write(
        orgId,
        id,
        {
          digestedAt: read.at,
          digestFailedAt: null,
          digestFailure: null,
          digestWaiting: null,
          ...picks,
        },
        trx,
      );
    });
  }

  async digestFailed(orgId: string, id: string, failure: DigestFailure): Promise<void> {
    await this.write(orgId, id, {
      // The time stays that of the first failure of a run of them: what waits is counted from it.
      digestFailedAt: sql<Date>`coalesce(digest_failed_at, ${failure.at})`,
      digestFailure: failure.reason,
      // What holds the reading back now is the provider's, not a limit's.
      digestWaiting: null,
    });
  }

  async digestWaits(orgId: string, id: string, words: string): Promise<void> {
    await this.write(orgId, id, { digestWaiting: words });
  }

  async spent(orgId: string, id: string, tokens: ModelTokens, at: Date): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      // A session deleted while it was read (its person deleted their account) still cost, in no person's name.
      const session = await this.one(orgId, id, trx)
        .set((eb) => ({
          modelInputTokens: eb("modelInputTokens", "+", tokens.input),
          modelOutputTokens: eb("modelOutputTokens", "+", tokens.output),
        }))
        .returning("principalId")
        .executeTakeFirst();
      await trx
        .insertInto("modelSpend")
        .values({
          orgId,
          principalId: session?.principalId ?? null,
          at,
          tokens: tokens.input + tokens.output,
        })
        .execute();
    });
  }

  async forgetSpentBefore(before: Date): Promise<void> {
    await this.db.deleteFrom("modelSpend").where("at", "<", before).execute();
  }

  async spentSince(since: Date): Promise<number> {
    const { total } = await this.db
      .selectFrom("modelSpend")
      .select(sql<number>`coalesce(sum(tokens), 0)::bigint`.as("total"))
      .where("at", ">", since)
      .executeTakeFirstOrThrow();
    return Number(total);
  }

  async spentBy(orgId: string, principalId: string, since: Date): Promise<Spent> {
    const total = sql<number>`coalesce(sum(tokens), 0)::bigint`;
    const { organization, person } = await this.db
      .selectFrom("modelSpend")
      .select([
        total.as("organization"),
        sql<number>`coalesce(sum(tokens) filter (where principal_id = ${principalId}), 0)::bigint`.as(
          "person",
        ),
      ])
      .where("orgId", "=", orgId)
      .where("at", ">", since)
      .executeTakeFirstOrThrow();
    return { organization: Number(organization), person: Number(person) };
  }

  async runningTurn(orgId: string, sessionId: string, since: Date): Promise<boolean> {
    const open = await this.db
      .selectFrom("sessionTurns")
      .select("id")
      .where("orgId", "=", orgId)
      .where("sessionId", "=", sessionId)
      .where("answer", "is", null)
      .where("at", ">", since)
      .limit(1)
      .executeTakeFirst();
    return open !== undefined;
  }

  async picks(orgId: string, principalId: string, project: string): Promise<string[]> {
    const newest = await this.mine(orgId, principalId)
      .select("briefPicks")
      .where("project", "=", project)
      .where("briefPicks", "is not", null)
      .orderBy("digestedAt", "desc")
      .orderBy("id", "desc")
      .executeTakeFirst();
    return newest?.briefPicks ?? [];
  }
}
