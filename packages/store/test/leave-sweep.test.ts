/**
 * What every use case does for a caller from before the person moved, stated for each one. What a
 * request in flight may do is decided by what it leaves behind: a write is refused with the words
 * of a moved memory, or with a refusal that wrote nothing; what the person keeps (a download) is
 * refused too; a page that only shows may show the old place, and the next one is right.
 *
 * The list comes from what core exports and from what the app does. A use case added with no
 * outcome here fails the first test; one that does not do what is stated fails the second.
 */
import { DELETE_ACCOUNT_WORDS } from "@uketsugi/contracts";
import * as core from "@uketsugi/core";
import { beforeAll, expect, test } from "vitest";
import {
  ADD_PERSON,
  onEachHost,
  organizationOfThree,
  type Host,
  type People,
} from "./support/leave-world.ts";

type Outcome =
  | "moved" // refused with the words of a moved memory
  | "refused" // refused for what it is, and nothing was written
  | "shows" // a page: it may show the old place
  | "no caller" // takes no caller of a person, or none that can be from before a move
  | "pure" // takes a caller and only works out a value from it: no store, nothing to refuse
  | "personal server"; // exists only where a person is in an organization for good

interface Ctx {
  readonly s: People;
  readonly host: Host;
  readonly fact: string;
  readonly task: string;
  /** What a live caller could act on, so that a refusal is for the caller and not for a made-up argument. */
  readonly note: string;
  readonly ruling: string;
}

const PRIVATE = "github.com/bob/sweep-private";
const SHARED = "github.com/acme/sweep-shared";
const CLIENT = { name: "claude-code", version: null, conversationId: "sweep-1" };
const CONVERSATION = { client: "claude-code", id: "sweep-1", project: PRIVATE };

type Port = core.CorePorts;
const ports = (c: Ctx): Port => c.s.ports;
const toolFailed = async (c: Ctx, name: string, args: Record<string, unknown>) => {
  const result = await c.s.app.callTool(c.s.bob, name, { project: PRIVATE, ...args }, CLIENT);
  if (result.isError) throw new Error(String(result.content[0]?.text));
};

/** Every function core exports and every function of the app, with what it does for a caller from before the move. */
const SWEEP: Record<string, { outcome: Outcome; call?: (c: Ctx) => Promise<unknown> }> = {
  // Writes and what the person keeps: the words of a moved memory.
  createNamedProject: {
    outcome: "moved",
    call: (c) => core.createNamedProject(ports(c), c.s.bob, { slug: "zz", name: "ZZ" }),
  },
  chooseTreatment: {
    outcome: "moved",
    call: (c) =>
      core.chooseTreatment(
        ports(c),
        c.s.bob,
        { project: SHARED, treatment: "private" },
        ADD_PERSON,
      ),
  },
  listProjects: { outcome: "moved", call: (c) => core.listProjects(ports(c), c.s.bob) },
  listGroups: { outcome: "moved", call: (c) => core.listGroups(ports(c), c.s.bob) },
  accountContents: { outcome: "moved", call: (c) => core.accountContents(ports(c), c.s.bob) },
  leftTeams: { outcome: "moved", call: (c) => core.leftTeams(ports(c), c.s.bob) },
  forgetInLeftTeam: {
    outcome: "moved",
    call: (c) => core.forgetInLeftTeam(ports(c), c.s.bob, { team: "any-team", project: PRIVATE }),
  },
  exportMine: { outcome: "moved", call: (c) => core.exportMine(ports(c), c.s.bob) },
  exportMarkdown: { outcome: "moved", call: (c) => core.exportMarkdown(ports(c), c.s.bob) },
  deleteAccount: {
    outcome: "moved",
    call: (c) => core.deleteAccount(ports(c), c.s.bob, { confirm: DELETE_ACCOUNT_WORDS }),
  },
  "app.beginSession": {
    outcome: "moved",
    call: (c) => c.s.app.beginSession(c.s.bob, CLIENT, PRIVATE),
  },
  "app.noteSession": {
    outcome: "moved",
    call: (c) => c.s.app.noteSession(c.s.bob, CONVERSATION, "A late note in src/x.ts:1."),
  },
  "app.noteLabelledSession": {
    outcome: "moved",
    call: (c) => c.s.app.noteLabelledSession(c.s.bob, "s-0000", "A late note in src/x.ts:1."),
  },
  "app.keepTurn": {
    outcome: "moved",
    call: (c) => c.s.app.keepTurn(c.s.bob, CONVERSATION, { request: "late" }),
  },
  "app.keepLabelledTurn": {
    outcome: "moved",
    call: (c) => c.s.app.keepLabelledTurn(c.s.bob, "s-0000", { request: "late" }),
  },
  "app.readsTurns": { outcome: "pure" },
  "app.endSession": { outcome: "moved", call: (c) => c.s.app.endSession(c.s.bob, CONVERSATION) },
  "app.callTool": {
    outcome: "moved",
    call: (c) => toolFailed(c, "publish_fact", { claim: "Late", citations: "q.ts:1" }),
  },
  // Refused for what they are: a member who has left is no administrator and has no such fact, project or task in the team.
  makeInvitation: { outcome: "refused", call: (c) => core.makeInvitation(ports(c), c.s.bob, {}) },
  makeGroup: {
    outcome: "refused",
    call: (c) => core.makeGroup(ports(c), c.s.bob, { name: "late" }),
  },
  addToGroup: {
    outcome: "refused",
    call: (c) => core.addToGroup(ports(c), c.s.bob, "everyone", { person: c.s.cy.principalId }),
  },
  removeFromGroup: {
    outcome: "refused",
    call: (c) => core.removeFromGroup(ports(c), c.s.bob, "everyone", c.s.cy.principalId, true),
  },
  handOver: {
    outcome: "refused",
    call: (c) => core.handOver(ports(c), c.s.bob, { person: c.s.cy.principalId }),
  },
  // A name is given where the person is: for a person who has moved it is refused, and the one who asks it first (`requireName`) too.
  namePerson: { outcome: "moved", call: (c) => core.namePerson(ports(c), c.s.bob, "Bobby") },
  requireName: {
    outcome: "moved",
    call: (c) =>
      core.requireName(ports(c), { ...c.s.bob, displayName: core.UNNAMED }, "Bobby", "Nothing."),
  },
  leaveTeam: { outcome: "refused", call: (c) => core.leaveTeam(ports(c), c.s.bob) },
  factDetail: { outcome: "refused", call: (c) => core.factDetail(ports(c), c.s.bob, c.fact) },
  correctFact: {
    outcome: "refused",
    call: (c) => core.correctFact(ports(c), c.s.bob, c.fact, { claim: "late" }),
  },
  confirmFact: {
    outcome: "refused",
    call: (c) => core.confirmFact(ports(c), c.s.bob, c.fact, { checked: "late" }),
  },
  showFact: {
    outcome: "moved",
    call: (c) => core.showFact(ports(c), c.s.bob, c.fact, { token: "late" }),
  },
  showFacts: {
    outcome: "moved",
    call: (c) => core.showFacts(ports(c), c.s.bob, { facts: [{ id: c.fact, token: "late" }] }),
  },
  listShowable: {
    outcome: "shows",
    call: (c) => core.listShowable(ports(c), c.s.bob, { project: PRIVATE }),
  },
  leaveGroup: { outcome: "refused", call: (c) => core.leaveGroup(ports(c), c.s.bob, "everyone") },
  wishFact: {
    outcome: "refused",
    call: (c) => core.wishFact(ports(c), c.s.bob, c.fact, true),
  },
  takeBackFact: { outcome: "refused", call: (c) => core.takeBackFact(ports(c), c.s.bob, c.fact) },
  redactFact: {
    outcome: "refused",
    call: (c) => core.redactFact(ports(c), c.s.bob, { id: c.fact }),
  },
  projectContents: {
    outcome: "refused",
    call: (c) => core.projectContents(ports(c), c.s.bob, { project: PRIVATE }),
  },
  deleteProject: {
    outcome: "refused",
    call: (c) => core.deleteProject(ports(c), c.s.bob, { project: PRIVATE }),
  },
  joinProjects: {
    outcome: "refused",
    call: (c) => core.joinProjects(ports(c), c.s.bob, { from: PRIVATE, into: SHARED }),
  },
  taskDetail: { outcome: "refused", call: (c) => core.taskDetail(ports(c), c.s.bob, c.task) },
  closeTask: { outcome: "refused", call: (c) => core.closeTask(ports(c), c.s.bob, c.task) },
  revertRuling: { outcome: "refused", call: (c) => core.revertRuling(ports(c), c.s.bob, c.ruling) },
  removeNote: { outcome: "refused", call: (c) => core.removeNote(ports(c), c.s.bob, c.note) },
  removeAllNotes: { outcome: "refused", call: (c) => core.removeAllNotes(ports(c), c.s.bob) },
  // Pages: they show, and may show the old place for the instant.
  listFacts: { outcome: "shows", call: (c) => core.listFacts(ports(c), c.s.bob, { limit: 20 }) },
  listTasks: {
    outcome: "shows",
    call: (c) => core.listTasks(ports(c), c.s.bob, { status: "open", limit: 20 }),
  },
  listNotes: { outcome: "shows", call: (c) => core.listNotes(ports(c), c.s.bob, {}) },
  listWishes: { outcome: "shows", call: (c) => core.listWishes(ports(c), c.s.bob, []) },
  wishesOf: { outcome: "shows", call: (c) => core.wishesOf(ports(c), c.s.bob) },
  listRulings: { outcome: "shows", call: (c) => core.listRulings(ports(c), c.s.bob) },
  activityReport: {
    outcome: "shows",
    call: (c) => core.activityReport(ports(c), c.s.bob, { days: 7 }),
  },
  listPeople: { outcome: "shows", call: (c) => core.listPeople(ports(c), c.s.bob) },
  "app.current": { outcome: "shows", call: (c) => c.s.app.current(c.s.bob) },
  joinTeam: {
    outcome: "refused",
    call: (c) => core.joinTeam(ports(c), c.s.bob, { invitation: "ukv_none" }),
  },
  lookAtInvitation: {
    outcome: "moved",
    call: (c) => core.lookAtInvitation(ports(c), c.s.bob, { invitation: "ukv_none" }),
  },
  // Where a person's sign-in is a token of the server's own: nobody there can leave.
  acceptToken: { outcome: "personal server" },
  ensureOwner: { outcome: "personal server" },
  invitePerson: { outcome: "personal server" },
  issueToken: { outcome: "personal server" },
  replaceTokens: { outcome: "personal server" },
  revokeToken: { outcome: "personal server" },
  removePerson: { outcome: "personal server" },
  scopeOf: { outcome: "pure" },
  shownTo: { outcome: "pure" },
  // The rest take no caller of a person: constructors, errors, pure functions, the worker, and what makes a person.
  ...Object.fromEntries(
    [
      "writesOf",
      "eventBy",
      "inLockOrder",
      "AnswerError",
      "AuthError",
      "EmbedError",
      "ModelError",
      "createApp",
      "failedResult",
      "UnknownToolError",
      "servedByModel",
      "MemoryMoved",
      "OrganizationChanged",
      "ServerStopping",
      "ToolFailure",
      "validateRequest",
      "createWorker",
      "armDigest",
      "createTokenIdentity",
      "principalSeed",
      "RevokedTokenError",
      "newSession",
      "hookProject",
      "isUuid",
      "isInvitationSecret",
      "checkModel",
      "renderMine",
      "toHex",
      "normalizeText",
      "passValuesOf",
      "app.tools",
      "app.challenge",
      "app.authenticate",
      "app.signIn",
    ].map((name) => [name, { outcome: "no caller" }]),
  ),
};

const names = (app: object) => [
  ...Object.entries(core)
    .filter(([, value]) => typeof value === "function")
    .map(([name]) => name),
  ...Object.keys(app).map((name) => `app.${name}`),
];

onEachHost("every use case for a caller from before the move", (open) => {
  let host: Host;
  let ctx: Ctx;
  beforeAll(async () => {
    host = open();
    const s = await organizationOfThree(host.store, 700, "-sweep");
    const fact = await s.calls(s.bob, PRIVATE)("publish_fact", {
      claim: "Sweep fact",
      citations: "a.ts:1",
    });
    const task = await s.calls(s.bob, PRIVATE)("publish_task", { title: "Sweep task" });
    await core.chooseTreatment(
      s.ports,
      s.bob,
      { project: SHARED, treatment: "shared" },
      ADD_PERSON,
    );
    const session = await host.store.sessions.latest(s.bob.orgId, s.bob.principalId, PRIVATE);
    if (session === null) throw new Error("the call left no session");
    await host.store.sessions.setNote(s.bob.orgId, session.id, {
      text: "A note",
      final: true,
      at: s.clock.now(),
    });
    const ruling = s.ports.ids.uuid();
    await host.rows(
      `insert into rulings (org_id, id, audience_id, decision, fact_id, decided_by_person, reasons, at)
       values ('${s.bob.orgId}', '${ruling}', '${s.bob.privateAudienceId}', 'merge_duplicate', '${fact.id}', '${s.bob.principalId}', '[]', now())`,
    );
    ctx = { s, host, fact: fact.id, task: task.task.id, note: session.displayId, ruling };
  });

  test("each of them has an outcome stated, and each outcome stated is of one that exists", () => {
    const present = names(ctx.s.app).sort();
    expect(Object.keys(SWEEP).sort()).toEqual(present);
  });

  test("a use case that says it takes no caller has none among its parameters", () => {
    const taking: string[] = [];
    const functions: Record<string, unknown> = {
      ...core,
      ...Object.fromEntries(Object.entries(ctx.s.app).map(([k, v]) => [`app.${k}`, v])),
    };
    for (const [name, { outcome }] of Object.entries(SWEEP)) {
      if (outcome !== "no caller") continue;
      const source = String(functions[name]);
      if (source.startsWith("class")) continue;
      const parameters = /^[^(]*\(([^)]*)\)/.exec(source)?.[1] ?? "";
      if (/\bcaller\b/i.test(parameters)) taking.push(name);
    }
    expect(taking).toEqual([]);
  });

  test("each does what is stated, and a refused one wrote nothing anywhere", async () => {
    const tables = (
      await host.rows(
        `select table_name as t from information_schema.columns
         where table_schema = 'public' and column_name = 'org_id' order by 1`,
      )
    ).map((row) => String(row.t));
    const total = async () => {
      const found: Record<string, number> = {};
      for (const table of tables) {
        const [row] = await host.rows(`select count(*)::int as n from ${table}`);
        found[table] = Number(row?.n);
      }
      return found;
    };
    await core.leaveTeam(ctx.s.ports, ctx.s.bob);
    const before = await total();
    for (const [name, { outcome, call }] of Object.entries(SWEEP)) {
      if (call === undefined) continue;
      const result = call(ctx).then(
        () => "done",
        (error: Error) => error.message,
      );
      if (outcome === "shows") expect(await result, name).toBe("done");
      else {
        const said = await result;
        expect(said, name).not.toBe("done");
        if (outcome === "moved") expect(said, name).toMatch(/moved to another organization/);
      }
    }
    expect(await total()).toEqual(before);
  });
});
