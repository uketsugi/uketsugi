/**
 * A button of the dashboard is there exactly when pressing it works: for each kind of reader (the
 * one who wrote it, a teammate, somebody outside the group, one whose project is not shared) and
 * each state of the record (new, redacted, held by another's agent, done), what the answer offers
 * (`can_confirm`, `can_correct`, `can_close`) is what the server then accepts, tried on a record of
 * its own each time so that one press cannot change what the next is offered.
 */
import {
  chooseTreatment,
  closeTask,
  confirmFact,
  correctFact,
  factDetail,
  listFacts,
  listTasks,
  redactFact,
  scopeOf,
  taskDetail,
  ToolFailure,
  type Caller,
} from "@uketsugi/core";
import { expect, test } from "vitest";
import { ADD_PERSON, CHECKABLE } from "./sharing-world.ts";
import { describeUseCases } from "./use-case-world.ts";
import { groupsWorld } from "./groups-world.ts";

/** Whether a press went through and did what its button says: a refusal, or nothing to do, is no. */
async function works(press: () => Promise<boolean>): Promise<boolean> {
  try {
    return await press();
  } catch (failure) {
    if (failure instanceof ToolFailure) return false;
    throw failure;
  }
}

describeUseCases("a button is offered exactly when pressing it works", (w) => {
  const g = groupsWorld(w);
  let made = 0;

  /** Ann shares a project with `design`; Bob does too, or has made no choice, which is private. */
  async function project(bobShares: boolean) {
    made += 1;
    const key = `github.com/acme/buttons-${made}`;
    await g.choose(g.ann, key, "design");
    if (bobShares) await g.choose(g.bob, key, "design");
    return key;
  }

  async function newFact(author: Caller, key: string, redacted: boolean) {
    made += 1;
    const claim = `Retry number ${made} backs off by doubling`;
    const fact = await g.calls(author, key)("publish_fact", { claim, citations: CHECKABLE });
    if (redacted) await redactFact(g.ports, await g.again(author), { id: fact.id });
    return fact.id;
  }

  /** `held`: the reader's agent holds it, where the reader may, and then perhaps stops sharing the project; `done`: its author finished it. */
  async function newTask(
    author: Caller,
    key: string,
    how: "new" | "held" | "held, then unshared" | "done",
    reader: Caller,
  ) {
    made += 1;
    const calls = g.calls(author, key);
    const { task } = await calls("publish_task", { title: `Step ${made} of the migration` });
    if (how.startsWith("held")) {
      await g
        .calls(reader, key)("claim_task", { id: task.id })
        .catch(() => undefined);
    }
    if (how === "held, then unshared") {
      const person = await g.again(reader);
      const away = { project: key, treatment: "private" } as const;
      await chooseTreatment(g.ports, person, away, ADD_PERSON).catch(() => undefined);
    }
    if (how === "done") {
      const claimed = await calls("claim_task", { id: task.id });
      await calls("update_task", { id: task.id, lease: claimed.lease, state: "done" });
    }
    return task.id;
  }

  /** What the list and the detail both offer the reader for a fact (nothing where they cannot see it). */
  async function offeredFact(as: Caller, key: string, id: string) {
    const listed = (await listFacts(g.ports, as, { project: key, limit: 100 })).facts;
    const offer = listed.find((entry) => entry.id === id);
    const detail = await factDetail(g.ports, as, id).then(
      (found) => found.fact,
      () => undefined,
    );
    expect(detail?.can_confirm).toBe(offer?.can_confirm);
    expect(detail?.can_correct).toBe(offer?.can_correct);
    // What is said where the button is not: the same in the list and in the detail.
    expect(detail?.cannot_confirm).toBe(offer?.cannot_confirm);
    return {
      confirm: offer?.can_confirm ?? false,
      correct: offer?.can_correct ?? false,
      said: offer?.cannot_confirm,
      shown: offer !== undefined && offer.status === "unconfirmed" && !offer.redacted,
    };
  }

  /** Whether the reader's check went through and confirmed the fact its writer sees. */
  const confirms = (as: Caller, writer: Caller, id: string) =>
    works(async () => {
      await confirmFact(g.ports, as, id, { checked: "read it" });
      const stored = await g.ports.store.facts.get(scopeOf(await g.again(writer)), id);
      return stored?.status === "confirmed";
    });

  const corrects = (as: Caller, id: string) =>
    works(async () => (await correctFact(g.ports, as, id, { claim: `${id} rewritten` })).changed);

  test("what a fact's answer offers, its server accepts", async () => {
    const seen = new Set<string>();
    const reasons = new Set<string>();
    const wrong: string[] = [];
    for (const bobShares of [true, false]) {
      for (const writer of [g.ann, g.bob]) {
        for (const redacted of [false, true]) {
          for (const reader of [g.ann, g.bob, g.cy]) {
            const key = await project(bobShares);
            const as = await g.again(reader);
            const about = `${as.displayName} on ${writer.displayName}'s ${redacted ? "redacted " : ""}fact, bob ${bobShares ? "shares" : "does not"}`;
            const checked = await newFact(writer, key, redacted);
            const offer = await offeredFact(as, key, checked);
            const confirmed = await confirms(as, writer, checked);
            if (offer.confirm !== confirmed) wrong.push(`confirm: ${about}`);
            // A fact that waits for a check says why the reader may not give it: from the rule, and never beside the button.
            if (offer.shown && offer.confirm === (offer.said !== undefined))
              wrong.push(`why not: ${about}`);
            reasons.add(`${offer.said}`);
            // Each press has a fact of its own: one may change what the next is offered.
            const worded = await newFact(writer, key, redacted);
            const offered = await offeredFact(as, key, worded);
            const corrected = await corrects(as, worded);
            if (offered.correct !== corrected) wrong.push(`correct: ${about}`);
            seen.add(`confirm ${confirmed}`).add(`correct ${corrected}`);
          }
        }
      }
    }
    expect(wrong).toEqual([]);
    expect([...reasons].sort()).toEqual(["own", "private_project", "undefined"]);
    // The proof is not empty: both answers were given for both buttons.
    expect([...seen].sort()).toEqual([
      "confirm false",
      "confirm true",
      "correct false",
      "correct true",
    ]);
  });
  test("what a task's answer offers, its server accepts", async () => {
    const seen = new Set<boolean>();
    const wrong: string[] = [];
    for (const bobShares of [true, false]) {
      for (const writer of [g.ann, g.bob]) {
        for (const how of ["new", "held", "held, then unshared", "done"] as const) {
          for (const reader of [g.ann, g.bob, g.cy]) {
            const key = await project(bobShares);
            const id = await newTask(writer, key, how, reader);
            const as = await g.again(reader);
            const listed = (
              await listTasks(g.ports, as, {
                project: key,
                limit: 100,
                ...(how === "done" ? { status: "done" as const } : {}),
              })
            ).tasks;
            const offer = listed.find((entry) => entry.id === id)?.can_close;
            const detail = await taskDetail(g.ports, as, id).then(
              (found) => found.task.can_close,
              () => undefined,
            );
            expect(detail).toBe(offer);
            const closed = await works(async () => (await closeTask(g.ports, as, id)).changed);
            if ((offer ?? false) !== closed) {
              wrong.push(`close: ${as.displayName} on ${writer.displayName}'s ${how} task`);
            }
            seen.add(closed);
          }
        }
      }
    }
    expect(wrong).toEqual([]);
    expect([...seen].sort()).toEqual([false, true]);
  });
});
