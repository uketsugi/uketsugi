import { scopeOf, type Caller, type NewFact, type Store } from "@uketsugi/core";
import { expect, test } from "vitest";
import { content, event, targetOf } from "./support.ts";

/** What the Store suite lends its wish cases: the store under test, two people in different organizations and its builders. */
export interface WishFixture {
  store(): Store;
  people(): readonly [Caller, Caller];
  now(): Date;
  fact(caller: Caller, claim: string): NewFact;
}

/** How a Store keeps the mark that a person wants every session of theirs told a fact's words. */
export function wishCases(fixture: WishFixture): void {
  test("a wish is a mark tied to the text: set and cleared by the unit, listed only while the text is the one marked, and cleared by new words", async () => {
    const store = fixture.store();
    const [alice, bob] = fixture.people();
    const told = (claim: string) => ({
      ...content(claim),
      citations: [
        {
          citation: { kind: "person" as const, who: "Ann", quote: claim },
          class: "testimony" as const,
        },
      ],
    });
    const draft = {
      ...fixture.fact(alice, "I like answers short, in bullet points"),
      content: told("I like answers short, in bullet points"),
    };
    const other = fixture.fact(alice, "A fact from a file, never a wish");
    const target = targetOf(alice, fixture.now());
    const wished = { author: alice.principalId, wished: true, limit: 10 };
    await store.unit(target, async (unit) => {
      await unit.facts.insert(draft);
      await unit.facts.insert(other);
      await unit.append(event(draft.id, alice.principalId));
    });
    expect(await store.facts.list(scopeOf(alice), wished)).toEqual([]);
    await store.unit(target, (unit) => unit.facts.wish(draft.id, true));
    const [marked] = await store.facts.list(scopeOf(alice), {
      ...wished,
      citedOnlyToPerson: true,
    });
    expect(marked).toMatchObject({ id: draft.id, wishedHash: draft.content.contentHash });
    // Nobody else's list holds it, and a fact that is not told by the person is not listed as one.
    expect(await store.facts.list(scopeOf(bob), { ...wished, author: alice.principalId })).toEqual(
      [],
    );
    await store.unit(target, (unit) => unit.facts.wish(other.id, true));
    expect(
      (await store.facts.list(scopeOf(alice), { ...wished, citedOnlyToPerson: true })).map(
        (fact) => fact.id,
      ),
    ).toEqual([draft.id]);
    // New words are not what was marked.
    await store.unit(target, (unit) =>
      unit.facts.rewrite(draft.id, told("I like answers long"), "kept"),
    );
    expect(await store.facts.list(scopeOf(alice), wished)).toEqual(
      expect.not.arrayContaining([expect.objectContaining({ id: draft.id })]),
    );
    expect((await store.facts.get(scopeOf(alice), draft.id))?.wishedHash).toBeNull();
    // Taking it back clears it.
    await store.unit(target, (unit) => unit.facts.wish(draft.id, true));
    await store.unit(target, (unit) => unit.facts.wish(draft.id, false));
    expect((await store.facts.get(scopeOf(alice), draft.id))?.wishedHash).toBeNull();
  });
}
