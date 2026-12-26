/**
 * An account's deletion against each act that can land while it runs, each placed on purpose at
 * the one moment that used to leave it half done: after everything is prepared and before the
 * account is erased. The person is told what happened: it is done in full, wherever their memory
 * stands by then, or it is refused and every fact of theirs is still there; and sent again after
 * a refusal it does what it says.
 */
import { DELETE_ACCOUNT_WORDS } from "@uketsugi/contracts";
import {
  deleteAccount,
  handOver,
  joinTeam,
  leaveTeam,
  makeInvitation,
  removeFromGroup,
  ToolFailure,
  type Caller,
} from "@uketsugi/core";
import { beforeAll, expect, test } from "vitest";
import { openEmbeddedStore } from "../src/embedded.ts";
import { onEachHost, organizationOfThree, type Host, type People } from "./support/leave-world.ts";

const PRIVATE = "github.com/acme/delete-order";
let made = 0;

/** The words a call came to, or `done`; a failure that is not a person's words ends the test. */
async function wordsOf(work: Promise<unknown>): Promise<string> {
  try {
    await work;
    return "done";
  } catch (error) {
    if (error instanceof ToolFailure) return `${error.text.what} ${error.text.next}`;
    throw error;
  }
}

/**
 * Deletes `person`'s account, and when the deletion reaches the erase of the account, runs `act`
 * first and lets the deletion go on once `act` has finished.
 */
async function deletingAround(
  host: Host,
  s: People,
  person: Caller,
  act: () => Promise<unknown>,
): Promise<string> {
  const { directory } = host.store;
  const around = new Proxy(directory, {
    get(target, property) {
      const value: unknown = Reflect.get(target, property, target);
      if (property !== "eraseAccount")
        return typeof value === "function" ? (value.bind(target) as unknown) : value;
      return async (...args: Parameters<typeof directory.eraseAccount>) => {
        await act();
        return directory.eraseAccount(...args);
      };
    },
  });
  const store = new Proxy(host.store, {
    get(target, property) {
      if (property === "directory") return around;
      const value: unknown = Reflect.get(target, property, target);
      return typeof value === "function" ? (value.bind(target) as unknown) : value;
    },
  });
  return wordsOf(deleteAccount({ ...s.ports, store }, person, { confirm: DELETE_ACCOUNT_WORDS }));
}

onEachHost("an account's deletion against each act that lands before it is erased", (open) => {
  let host: Host;
  beforeAll(() => {
    host = open();
  });

  /** A team of three where `bob` has three facts of his own, and a lone person with a link to bring in. */
  async function world() {
    const s = await organizationOfThree(host.store, 3400 + (made += 1), `-o${made}`);
    for (let i = 0; i < 3; i += 1) {
      await s.calls(s.bob, PRIVATE)("publish_fact", {
        claim: `Bob ${made} ${i}`,
        citations: "a.ts:1",
      });
    }
    const ann = (await host.store.directory.callerOf(s.ann.orgId, s.ann.principalId)) ?? s.ann;
    return { s, ann, bob: s.bob };
  }

  const factsOf = async (person: Caller) =>
    (await host.rows(`select 1 from facts where author = '${person.principalId}'`)).length;
  const liveRows = async (person: Caller) =>
    (
      await host.rows(
        `select subject as s from principals where id = '${person.principalId}' and removed_at is null`,
      )
    ).filter((row) => !String(row.s).startsWith("erased:"));

  /** Refused: every fact is there, the person is live, and sent again the deletion does what it says. */
  async function stillWhole(s: People, person: Caller, answer: string, again: "done" | RegExp) {
    expect(answer).not.toBe("done");
    expect(await factsOf(person)).toBe(3);
    expect(await liveRows(person)).toHaveLength(1);
    const current =
      (await host.store.directory.callerOf(person.orgId, person.principalId)) ??
      (await host.store.directory.callerOf(
        String(
          (
            await host.rows(
              `select org_id as o from principals where id = '${person.principalId}' and removed_at is null`,
            )
          )[0]?.o,
        ),
        person.principalId,
      )) ??
      person;
    const second = await wordsOf(
      deleteAccount(s.ports, current, { confirm: DELETE_ACCOUNT_WORDS }),
    );
    if (again === "done") expect(second).toBe("done");
    else expect(second).toMatch(again);
  }

  test("a leave of the person's own, in between: refused, every fact still there, and then it is done", async () => {
    const { s, bob } = await world();
    const answer = await deletingAround(host, s, bob, () => leaveTeam(s.ports, bob));
    expect(answer).toMatch(/moved to another organization/);
    await stillWhole(s, bob, answer, "done");
    expect(await factsOf(bob)).toBe(0);
    expect(await liveRows(bob)).toEqual([]);
  }, 60_000);

  test("the administrator's Remove, in between: refused, every fact still there, and then it is done", async () => {
    const { s, ann, bob } = await world();
    const answer = await deletingAround(host, s, bob, () =>
      removeFromGroup(s.ports, ann, "everyone", bob.principalId, true),
    );
    expect(answer).toMatch(/moved to another organization/);
    await stillWhole(s, bob, answer, "done");
    expect(await factsOf(bob)).toBe(0);
  }, 60_000);

  test("a hand-over to the person, in between: refused in words, every fact still there", async () => {
    const { s, ann, bob } = await world();
    const answer = await deletingAround(host, s, bob, () =>
      handOver(s.ports, ann, { person: bob.principalId }),
    );
    expect(answer).toMatch(/other people/i);
    await stillWhole(s, bob, answer, /other people/i);
  }, 60_000);

  test("a person who joins the person's team, in between: refused in words, every fact still there", async () => {
    const { s } = await world();
    const lone = await s.signIn(`lone-${made}`);
    await s.calls(lone, PRIVATE)("publish_fact", { claim: `Lone ${made}`, citations: "a.ts:1" });
    const guest = await s.signIn(`guest-${made}`);
    const link = (await makeInvitation(s.ports, lone, {})).secret;
    const answer = await deletingAround(host, s, lone, () =>
      joinTeam(s.ports, guest, { invitation: link, name: `guest-${made}` }),
    );
    expect(answer).toMatch(/other people/i);
    expect(await factsOf(lone)).toBe(1);
    expect(await liveRows(lone)).toHaveLength(1);
  }, 60_000);

  test("a session of theirs that writes in between: done in full, the late fact gone with the rest", async () => {
    const { s, bob } = await world();
    const answer = await deletingAround(host, s, bob, () =>
      s.calls(bob, PRIVATE)("publish_fact", { claim: `Late ${made}`, citations: "a.ts:1" }),
    );
    expect(answer).toBe("done");
    expect(await factsOf(bob)).toBe(0);
    expect(await liveRows(bob)).toEqual([]);
  }, 60_000);
});

test("the edition is told the person's sign-in for every place they were in, in the one transaction", async () => {
  const told: [string, string][] = [];
  const store = await openEmbeddedStore({
    extension: {
      migrationTable: "edition_migration",
      migrations: {},
      opened: () => undefined,
      erasing: (_trx, orgId, _person, subject) => {
        told.push([orgId, subject]);
        return Promise.resolve();
      },
    },
  });
  const s = await organizationOfThree(store, 3900, "-t");
  const left = await leaveTeam(s.ports, s.bob);
  await deleteAccount(s.ports, left, { confirm: DELETE_ACCOUNT_WORDS });
  // Every place the person was in: the one they are live in, the team they left, and the
  // organization they were alone in before they joined it.
  const subject = "https://idp.example#bob-t";
  expect(told.map(([, said]) => said)).toEqual([subject, subject, subject]);
  expect(new Set(told.map(([org]) => org)).size).toBe(3);
  expect(told.map(([org]) => org)).toContain(left.orgId);
  expect(told.map(([org]) => org)).toContain(s.bob.orgId);
  await store.close();
});
