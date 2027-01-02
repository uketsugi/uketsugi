/**
 * The tables as the query builder sees them, in the domain's names (`connect` in `codec.ts`
 * renames). The DDL is the migration; this file is its types and nothing else. A column that
 * holds a code is typed with the code's own list. uuid columns are strings, timestamptz columns
 * are `Date`s, bytea columns are bytes, jsonb is written as JSON text and read parsed, int8 is
 * read as a number.
 */
import type {
  AUDIENCE_KINDS,
  ClassedCitation,
  CredentialKind,
  EventKind,
  FlagKind,
  JobKind,
  ProjectRef,
  RestsOn,
  RulingDecision,
  Status,
  TaskNote,
  TaskState,
} from "@uketsugi/core";
import type { ColumnType, Generated, GeneratedAlways } from "kysely";

type Json<T> = ColumnType<T, string, string>;
type Bytes = Uint8Array;

export interface Database {
  principals: {
    orgId: string;
    id: string;
    displayName: string;
    subject: string;
    removedAt: Date | null;
    administrator: boolean;
  };
  credentials: {
    orgId: string;
    id: string;
    principalId: string;
    kind: CredentialKind;
    label: string;
    tokenHash: Bytes;
    createdAt: Date;
    lastUsedAt: Date | null;
    revokedAt: Date | null;
  };
  audiences: {
    orgId: string;
    id: string;
    kind: (typeof AUDIENCE_KINDS)[number];
    ownerId: string | null;
    name: string | null;
  };
  audienceMembers: {
    orgId: string;
    audienceId: string;
    principalId: string;
    addedBy: string | null;
    addedAt: Date | null;
  };
  invitations: {
    orgId: string;
    id: string;
    tokenHash: Bytes;
    createdBy: string;
    createdAt: Date;
    expiresAt: Date;
    usedAt: Date | null;
  };
  audienceHead: { orgId: string; audienceId: string; lastSeq: number };
  projects: {
    orgId: string;
    key: string;
    kind: ProjectRef["kind"];
    /** The group that owns it, for a project made for a group; null for every other. */
    groupId: string | null;
    /** The group's name for it and one line on its work: set with `groupId`. */
    name: string | null;
    about: string | null;
  };
  projectChoices: {
    orgId: string;
    principalId: string;
    project: string;
    audienceId: string | null;
    displayName: string | null;
  };
  projectNames: {
    orgId: string;
    principalId: string;
    name: string;
    project: string;
  };
  sessions: {
    orgId: string;
    id: string;
    principalId: string;
    displayId: string;
    clientName: string;
    clientVersion: string | null;
    conversationId: string | null;
    project: string | null;
    firstCallAt: Date;
    lastCallAt: Date;
    lastSearchAt: Date | null;
    lastPublishAt: Date | null;
    refusedCalls: number;
    calls: number;
    briefedAt: Date | null;
    ranCheck: Generated<boolean>;
    noteText: string | null;
    noteFinal: boolean | null;
    noteAt: Date | null;
    digestedAt: Date | null;
    modelInputTokens: Generated<number>;
    modelOutputTokens: Generated<number>;
    digestFailedAt: Date | null;
    digestFailure: string | null;
    digestWaiting: string | null;
    briefPicks: ColumnType<string[] | null, string | null, string | null>;
  };
  modelSpend: {
    orgId: string;
    principalId: string | null;
    at: Date;
    tokens: number;
  };
  sessionTurns: {
    orgId: string;
    sessionId: string;
    id: string;
    request: string | null;
    answer: string | null;
    at: Date;
  };
  facts: {
    orgId: string;
    id: string;
    audienceId: string;
    project: string;
    claim: string | null;
    detail: string | null;
    question: string | null;
    citations: ColumnType<ClassedCitation[] | null, string | null, string | null>;
    status: Status;
    author: string;
    contentHash: Bytes;
    claimHash: Bytes;
    /** The content hash the author agreed to show to others; counts while it is the fact's own. */
    shownHash: Bytes | null;
    shownTo: string | null;
    shownAt: Date | null;
    /** The content hash its author wants every session of theirs told at its start; counts while it is the fact's own. */
    wishedHash: Bytes | null;
    /** The files the fact was worked out from; cleared with the words they stood for. */
    restsOn: ColumnType<RestsOn | null, string | null, string | null>;
    supersededBy: string | null;
    /** A halfvec, written in its text form `[1,2,…]`. */
    vector: string | null;
    createdAt: Date;
    updatedAt: Date;
    redactedAt: Date | null;
    digestSession: string | null;
    searchText: GeneratedAlways<string>;
    tsv: GeneratedAlways<string>;
  };
  factIdents: { orgId: string; factId: string; ident: string };
  citedFacts: { orgId: string; factId: string; citedFact: string };
  confirmations: {
    orgId: string;
    factId: string;
    person: string;
    audienceId: string;
    at: Date;
    sourceVersion: string | null;
    checked: string | null;
  };
  flags: {
    orgId: string;
    id: string;
    audienceId: string;
    factId: string;
    kind: FlagKind;
    raisedByPerson: string | null;
    raisedByJob: string | null;
    at: Date;
    clearedAt: Date | null;
  };
  events: {
    orgId: string;
    audienceId: string;
    seq: number;
    at: Date;
    actorPerson: string | null;
    actorJob: string | null;
    session: string | null;
    kind: EventKind;
    subject: string;
    payload: Json<Record<string, unknown>>;
  };
  rulings: {
    orgId: string;
    id: string;
    audienceId: string;
    decision: RulingDecision;
    factId: string;
    decidedByPerson: string | null;
    decidedByJob: string | null;
    reasons: Json<string[]>;
    revertedBy: string | null;
    at: Date;
  };
  /** The one row naming the model that made every stored vector; none until a model has opened a store that has no vectors. */
  embeddingModel: { id: 1; model: string };
  outbox: {
    orgId: string;
    id: string;
    /** Null for a job about a session, which has no audience. */
    audienceId: string | null;
    kind: JobKind;
    subject: string;
    runAfter: Date;
    attempts: Generated<number>;
    lockedUntil: Date | null;
    dead: Generated<boolean>;
  };
  tasks: {
    orgId: string;
    id: string;
    audienceId: string;
    project: string;
    title: string;
    description: string | null;
    state: TaskState;
    version: number;
    tracked: boolean;
    publisher: string;
    leaseTokenHash: Bytes | null;
    leaseHolder: string | null;
    leaseSession: string | null;
    leaseExpiresAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  };
  taskNotes: {
    orgId: string;
    taskId: string;
    id: string;
    audienceId: string;
    kind: TaskNote["kind"];
    author: string;
    session: string;
    text: string;
    at: Date;
  };
}
