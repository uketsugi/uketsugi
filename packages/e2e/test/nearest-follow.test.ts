/**
 * What a search shows when fewer facts matched than were asked for, on each engine a store runs on:
 * the nearest of the rest follow the matches, and the result still says how many matched, how sure
 * it is of them, and that it found nothing when none did. The PostgreSQL half runs when a server is
 * given: see testkit's `postgres.ts`.
 */
import { MATCHES_END, nearestFollow, noConfidentMatch, NOTHING_FOUND } from "@uketsugi/contracts";
import {
  createApp,
  createTokenIdentity,
  listFacts,
  SEARCH_PROFILE,
  type Caller,
} from "@uketsugi/core";
import { openLocalPorts } from "@uketsugi/server";
import {
  createTestDatabase,
  FakeClock,
  FakeEmbedder,
  TEST_POSTGRES_URL,
  toolCaller,
  type TestDatabase,
  type ToolCaller,
} from "@uketsugi/testkit";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { CHECKABLE, sharedWorld } from "./sharing-world.ts";
import { CLIENT, describeUseCases } from "./use-case-world.ts";

const ENGINES = ["embedded", ...(TEST_POSTGRES_URL === "" ? [] : ["postgres"])];
const PROJECT = "github.com/acme/home";
/** Asks about two things. The fact about the first holds most of its words, the fact about the second one of them. */
const QUESTION = "cough visit or skin tag";

describe.each(ENGINES)("the nearest facts follow the matches: %s", (engine) => {
  let database: TestDatabase | undefined;
  let local: Awaited<ReturnType<typeof openLocalPorts>>;
  let call: ToolCaller;
  let withoutModel: ToolCaller;
  let cough = "";
  let skinTag = "";
  let gym = "";

  beforeAll(async () => {
    if (engine === "postgres") database = await createTestDatabase();
    const embedder = new FakeEmbedder();
    local = await openLocalPorts({ embedder, databaseUrl: database?.url });
    const ports = { ...local.ports, clock: new FakeClock() };
    await ports.store.jobs.embedMissing(embedder.model, ports.clock.now());
    const client = { name: "nearest-test", version: null, conversationId: null };
    call = toolCaller(createApp(ports), local.owner, client, PROJECT);
    withoutModel = toolCaller(
      createApp({ ...ports, embedder: null }),
      local.owner,
      client,
      PROJECT,
    );
    const publish = async (claim: string, project = PROJECT) =>
      (await call("publish_fact", { project, claim, citations: ["notes.md"] })).id;
    cough = await publish("The cough visit was also about a skin rash");
    gym = await publish("The gym opens at seven on Tuesdays");
    skinTag = await publish("Doctor Lee removed the tag on 24 February");
    await publish("The luggage tag is blue", "github.com/acme/elsewhere");
  });
  afterAll(async () => {
    await local.close();
    await database?.drop();
  });

  test("a question about two things brings the fact about the second after the one that matched", async () => {
    const found = await call("search_facts", { query: QUESTION, explain: true });
    expect(found.facts.map((fact) => fact.id)).toEqual([cough, skinTag, gym]);
    expect(found).toMatchObject({ matched: 1, shown: 3, confidence: "strong" });
    // One harness hands its model the text and another the structured result: each parts the two.
    expect(found.message).toBe(
      "the last 2 facts did not match the question and may be about something else",
    );
    expect(found.facts.map((fact) => fact.matched)).toEqual([undefined, false, false]);
    const lines = found.text.split("\n");
    expect(lines.slice(0, 2)).toEqual([found.message, "1 matched · 3 shown · confidence strong"]);
    expect(lines.filter((line) => !line.startsWith("  ")).slice(2, 6)).toEqual([
      expect.stringMatching(cough),
      "--- the facts below did not match the question and may be about something else ---",
      expect.stringMatching(skinTag),
      expect.stringMatching(gym),
    ]);
    const { candidates } = found.explain as { candidates: { id: string; matched: boolean }[] };
    expect(candidates.map((entry) => [entry.id, entry.matched])).toEqual([
      [cough, true],
      [skinTag, false],
      [gym, false],
    ]);
  });

  test("what a result says of the facts that did not match counts the ones it shows, not the ones the ranking chose", async () => {
    // A nearest fact the views drop (here a redacted one) is not shown, so it is not counted.
    const lent = <T extends object>(target: T, over: Record<string, unknown>): T =>
      new Proxy(target, {
        get(held, key) {
          if (typeof key === "string" && key in over) return over[key];
          const value = Reflect.get(held, key, held) as unknown;
          return typeof value === "function" ? (value as () => unknown).bind(held) : value;
        },
      });
    const facts = lent(local.ports.store.facts, {
      getMany: async (...args: Parameters<typeof local.ports.store.facts.getMany>) =>
        (await local.ports.store.facts.getMany(...args)).map((fact) =>
          fact.id === gym ? { ...fact, claim: null } : fact,
        ),
    });
    const ports = {
      ...local.ports,
      clock: new FakeClock(),
      store: lent(local.ports.store, { facts }),
    };
    const client = { name: "dropped", version: null, conversationId: null };
    const found = await toolCaller(
      createApp(ports),
      local.owner,
      client,
      PROJECT,
    )("search_facts", {
      query: QUESTION,
    });
    expect(found.facts.map((fact) => fact.id)).toEqual([cough, skinTag]);
    expect(found.message).toBe(nearestFollow(1));
  });

  test("the limit bounds the result, and one the matches fill says nothing of others", async () => {
    const two = await call("search_facts", { query: QUESTION, limit: 2 });
    expect(two.facts.map((fact) => fact.id)).toEqual([cough, skinTag]);
    const one = await call("search_facts", { query: QUESTION, limit: 1 });
    expect(one).toMatchObject({ matched: 1, shown: 1, facts: [{ id: cough }] });
    expect(one.message).toBeUndefined();
    expect(one.text).not.toContain(MATCHES_END);
  });

  test("a search that matched nothing shows nothing and says so", async () => {
    const found = await call("search_facts", { query: "kubernetes pod restarts" });
    expect(found).toMatchObject({ matched: 0, shown: 0, facts: [], message: NOTHING_FOUND });
  });

  test("a weak match stays weak: the facts after it are not counted as matches", async () => {
    const found = await call("search_facts", { query: "rash visit in Lisbon Porto Braga Faro" });
    expect(found).toMatchObject({ matched: 0, message: NOTHING_FOUND });
    const profile = { coverageAdmission: 0.25, keywordFloor: 0.25 };
    const loose = toolCaller(
      createApp({ ...local.ports, searchProfile: { ...SEARCH_PROFILE, ...profile } }),
      local.owner,
      { name: "loose", version: null, conversationId: null },
      PROJECT,
    );
    const weak = await loose("search_facts", { query: "rash visit in Lisbon Porto Braga Faro" });
    expect(weak).toMatchObject({ matched: 1, shown: 3, confidence: "low" });
    expect(weak.message).toBe(`${noConfidentMatch(1)} · ${nearestFollow(2)}`);
  });

  test("with no model a search shows what shares its words, as before", async () => {
    const found = await withoutModel("search_facts", { query: QUESTION });
    expect(found).toMatchObject({ matched: 2, shown: 2, degraded: ["no_model"] });
    expect(found.message).toBeUndefined();
  });

  test("the dashboard's search lists the matches alone", async () => {
    const page = await listFacts(local.ports, local.owner, {
      project: PROJECT,
      q: QUESTION,
      limit: 25,
    });
    expect(page.facts.map((fact) => fact.id)).toEqual([cough]);
    expect(page.matched).toBe(1);
  });

  test("a flagged fact stands below one like it among the nearest too", async () => {
    await call("publish_fact", {
      claim: "Nurse Kim removed a tag on 2 March",
      citations: ["n.md"],
    });
    const order = async () =>
      (await call("search_facts", { query: QUESTION })).facts.map((fact) => fact.id);
    const [match, ahead = "", behind, ...rest] = await order();
    expect([ahead, behind]).toContain(skinTag);
    await call("update_fact", { id: ahead, flag: "stale" });
    expect(await order()).toEqual([match, behind, ahead, ...rest]);
  });
});

describeUseCases("the nearest facts are those the asker may see", (w) => {
  const s = sharedWorld(w);

  test("another person's private facts take no room from the ones the asker may see", async () => {
    const ports = { ...s.ports, embedder: w.embedder };
    const app = createApp({
      ...ports,
      identity: createTokenIdentity(ports),
      // so few are read by meaning that one hidden fact among them would leave no room
      searchProfile: { ...SEARCH_PROFILE, passLimit: 1 },
    });
    const as = (who: Caller) => toolCaller(app, who, CLIENT, PROJECT);
    await s.choose(s.ann, PROJECT, "shared");
    const publish = async (claim: string, citation: unknown) =>
      as(s.ann)("publish_fact", { claim, citations: [citation] });
    const match = await publish("The cough visit was also about a skin rash", CHECKABLE);
    const seen = await publish("Doctor Lee removed the tag on 24 February", CHECKABLE);
    const hidden = await publish("Skin tag appointments tire Ann", { kind: "person", who: "Ann" });
    expect(hidden.audience).toBe("private");
    const nearest = async (who: Caller) =>
      (await as(who)("search_facts", { query: QUESTION })).facts.map((fact) => fact.id);
    expect(await nearest(s.ann)).toEqual([match.id, hidden.id]);
    expect(await nearest(s.bob)).toEqual([match.id, seen.id]);
  });
});
