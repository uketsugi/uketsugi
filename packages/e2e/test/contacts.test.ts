/**
 * A phone number or an e-mail address in a fact is kept for its person. Where nobody else can see
 * the project nothing changes; where it is shared with a group the fact stays its person's alone
 * until they show it, whether the project was shared before the fact was written or after, and
 * whether the fact came into the project by being written there or by a join.
 */
import { correctFact, factDetail, joinProjects, showFact } from "@uketsugi/core";
import { expect, test } from "vitest";
import { sharedWorld } from "./sharing-world.ts";
import { describeUseCases } from "./use-case-world.ts";

const PUBLIC = { kind: "web", url: "https://example.com/plumbers" };
const CONTACT = "Call the plumber on +1 415 555 2671 or plumber.joe@corp.io";
const BARE = "The plumber works on weekdays only";

describeUseCases("contacts are kept for their person and shown only as they choose", (w) => {
  const s = sharedWorld(w);
  let made = 0;
  const project = () => `github.com/acme/contacts-${(made += 1)}`;

  /** What a colleague's agent finds of a claim, by search: nothing when it is not shared with them. */
  async function bobFinds(where: string, id: string) {
    const found = await s.calls(s.bob, where)("search_facts", { id });
    return found.facts.find((fact) => fact.id === id);
  }

  test("in a project nobody else sees, the words are stored with the contact in the claim, the detail and a quote", async () => {
    const where = project();
    const made = await s.calls(s.ann, where)("publish_fact", {
      claim: CONTACT,
      detail: "Mail ann.smith@corp.io for the invoice",
      citations: [PUBLIC, { kind: "web", url: PUBLIC.url, quote: "ask on 415-555-0199" }],
    });
    expect(made.redacted).toBeUndefined();
    const stored = (await factDetail(s.ports, s.ann, made.id)).fact;
    expect(stored.claim).toBe(CONTACT);
    expect(stored.detail).toBe("Mail ann.smith@corp.io for the invoice");
    expect(stored.citations.map((entry) => entry.quote)).toContain("ask on 415-555-0199");
  });

  test("secrets, a card number and a social security number are still replaced", async () => {
    const where = project();
    const made = await s.calls(s.ann, where)("publish_fact", {
      claim: `${CONTACT}. Card 4111 1111 1111 1111, SSN 536-90-4399`,
      citations: [PUBLIC],
    });
    expect(made.redacted).toEqual([
      { field: "claim", rule: "credit-card" },
      { field: "claim", rule: "us-ssn" },
    ]);
  });

  test("in a shared project a fact with a contact is its person's alone until they show it, and then it reads as written", async () => {
    const where = project();
    await s.choose(s.ann, where, "shared");
    await s.choose(s.bob, where, "shared");
    const ann = s.calls(s.ann, where);
    const plain = await ann("publish_fact", { claim: BARE, citations: [PUBLIC] });
    const made = await ann("publish_fact", { claim: CONTACT, citations: [PUBLIC] });
    expect(await bobFinds(where, plain.id)).toMatchObject({ claim: BARE });
    expect(await bobFinds(where, made.id)).toBeUndefined();
    expect(made.private_because).toContain("phone number or an e-mail address");

    const { showing, private_because: because } = await factDetail(s.ports, s.ann, made.id);
    expect(because).toBe("has_contact");
    expect(showing).toMatchObject({ state: "offer", kind: "fact", said: { claim: CONTACT } });
    await showFact(s.ports, s.ann, made.id, { token: showing?.token ?? "" });
    expect(await bobFinds(where, made.id)).toMatchObject({ claim: CONTACT, audience: "shared" });
  });

  test("a contact written before the project was shared is held back when it is, and shown when its person says so", async () => {
    const where = project();
    const ann = s.calls(s.ann, where);
    const made = await ann("publish_fact", { claim: CONTACT, citations: [PUBLIC] });
    const plain = await ann("publish_fact", { claim: BARE, citations: [PUBLIC] });
    await s.choose(s.ann, where, "shared");
    await s.choose(s.bob, where, "shared");
    expect(await bobFinds(where, plain.id)).toBeDefined();
    expect(await bobFinds(where, made.id)).toBeUndefined();
    expect((await factDetail(s.ports, s.ann, made.id)).showing?.state).toBe("offer");
  });

  test("a correction that takes the contact out lets the fact go to the group, and one that brings it in takes it home", async () => {
    const where = project();
    await s.choose(s.ann, where, "shared");
    await s.choose(s.bob, where, "shared");
    const made = await s.calls(s.ann, where)("publish_fact", {
      claim: CONTACT,
      citations: [PUBLIC],
    });
    expect(await bobFinds(where, made.id)).toBeUndefined();
    await correctFact(s.ports, s.ann, made.id, { claim: BARE });
    expect(await bobFinds(where, made.id)).toMatchObject({ claim: BARE });
    await correctFact(s.ports, s.ann, made.id, { claim: CONTACT });
    expect(await bobFinds(where, made.id)).toBeUndefined();
  });

  test("a contact in the address of a citation holds the fact back as one in its words does", async () => {
    const where = project();
    await s.choose(s.ann, where, "shared");
    await s.choose(s.bob, where, "shared");
    const ann = s.calls(s.ann, where);
    for (const url of [
      "https://crm.corp.io/lookup?email=joe@corp.io",
      "https://crm.corp.io/lookup?email=joe%40corp.io&tel=%2B14155552671",
    ]) {
      const made = await ann("publish_fact", {
        claim: `The CRM ${url.length} finds a person`,
        citations: [{ kind: "web", url }],
      });
      expect(await bobFinds(where, made.id)).toBeUndefined();
      expect(made.private_because).toContain("phone number or an e-mail address");
    }
  });

  test("a contact written in a folder and joined into a shared project does not reach the group", async () => {
    const folder = `file://box/home/ann/contacts-${(made += 1)}`;
    const into = project();
    const written = await s.calls(s.ann, folder)("publish_fact", {
      claim: CONTACT,
      citations: [PUBLIC],
    });
    await joinProjects(s.ports, s.ann, { from: folder, into });
    await s.choose(s.ann, into, "shared");
    await s.choose(s.bob, into, "shared");
    expect(await bobFinds(into, written.id)).toBeUndefined();
    const mine = await s.calls(s.ann, into)("search_facts", { id: written.id });
    expect(mine.facts[0]).toMatchObject({ claim: CONTACT });
  });
});
