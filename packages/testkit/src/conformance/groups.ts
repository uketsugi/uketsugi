import type { Caller, Store, UnitTarget } from "@uketsugi/core";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { FakeClock, FakeIdGen } from "../fakes.ts";
import { waitingOnHeldUnit } from "../held-unit.ts";
import { person, targetOf, type StoreHarness } from "./support.ts";

/**
 * What a Store must do for the groups of an organization: a unit reaches only the groups its
 * person is a member of, takes their heads in the order of their ids, and a removal from a group
 * or from the organization waits for a unit that holds the head.
 */
export function describeGroupConformance(name: string, harness: StoreHarness): void {
  describe(`${name}: groups`, () => {
    const clock = new FakeClock();
    const ids = new FakeIdGen(12);
    let store: Store;
    let database: string | null = null;
    let alice: Caller;
    let carol: Caller;

    /** Adds a person to the organization of `of`. */
    async function addedTo(of: Caller, subject: string): Promise<Caller> {
      const seed = {
        subject,
        displayName: subject,
        orgId: of.orgId,
        principalId: ids.uuid(),
        audienceId: ids.uuid(),
      };
      await store.directory.addPerson(seed, ids.uuid(), []);
      const added = await store.directory.callerOf(of.orgId, seed.principalId);
      if (added === null) throw new Error(`${subject} was added`);
      return added;
    }

    const asAlice = () => targetOf(alice, clock.now());

    beforeAll(async () => {
      const opened = await harness.open();
      store = opened;
      database = opened.database ?? null;
      alice = await person(store, ids, "test:alice");
      const seed = {
        subject: "test:carol",
        displayName: "carol",
        orgId: alice.orgId,
        principalId: ids.uuid(),
        audienceId: ids.uuid(),
      };
      await store.directory.addPerson(seed, ids.uuid(), []);
      const added = await store.directory.callerOf(alice.orgId, seed.principalId);
      if (added === null) throw new Error("carol was added");
      carol = added;
    });

    afterAll(() => store.close());

    test("a unit reaches only a group its person is a member of, and refuses another at once", async () => {
      const others = { id: ids.uuid(), name: "others-only" };
      expect(await store.directory.createGroup(alice.orgId, others)).toBe(true);
      await expect(store.unit(asAlice(), (unit) => unit.on(others.id))).rejects.toThrow(
        "a unit reaches only the groups its person is a member of",
      );
      await store.directory.addMember(alice.orgId, others.id, carol.principalId);
      await expect(store.unit(asAlice(), (unit) => unit.on(others.id))).rejects.toThrow(
        "a unit reaches only the groups its person is a member of",
      );
      await store.directory.addMember(alice.orgId, others.id, alice.principalId);
      await expect(store.unit(asAlice(), (unit) => unit.on(others.id))).resolves.toBeDefined();
    });

    /**
     * A unit of `holder` holds the head of `group` while `queue` starts what must wait for it and
     * waits until the database says they do (`waiting(2)`: two are). The unit is let go after, and
     * what was queued is done: its results come back. `queue` returns the promises of what it queued.
     */
    async function holdingHead(
      holder: UnitTarget,
      group: string,
      queue: (watching: {
        store: Store;
        waiting: (count: number) => Promise<void>;
      }) => Promise<Promise<unknown>[]>,
    ): Promise<unknown[]> {
      const watching = waitingOnHeldUnit(store, database);
      let release: () => void = () => undefined;
      const held = new Promise<void>((resolve) => (release = resolve));
      let inside: () => void = () => undefined;
      const entered = new Promise<void>((resolve) => (inside = resolve));
      const writing = store.unit(holder, async (unit) => {
        await unit.on(group);
        inside();
        await held;
      });
      await entered;
      try {
        const queued = await queue(watching);
        release();
        await writing;
        return await Promise.all(queued);
      } finally {
        release();
      }
    }

    /** Runs `removal` while a unit holds `group`'s head, and says whether it had gone through by the time the database showed it waiting. */
    async function removedWhileHeld(
      holder: UnitTarget,
      group: string,
      removal: (store: Store) => Promise<unknown>,
    ): Promise<boolean> {
      let removed = false;
      let early = false;
      await holdingHead(holder, group, async (watching) => {
        const done = removal(watching.store).then(() => (removed = true));
        await watching.waiting(1);
        early = removed;
        return [done];
      });
      return early;
    }

    test("a removal waits for a unit that holds the group's head, and a unit after it is refused", async () => {
      const group = { id: ids.uuid(), name: "removal-race" };
      await store.directory.createGroup(alice.orgId, group);
      await store.directory.addMember(alice.orgId, group.id, alice.principalId);
      const early = await removedWhileHeld(asAlice(), group.id, (on) =>
        on.directory.removeMember(alice.orgId, group.id, alice.principalId),
      );
      expect(early, "the removal went through while a unit held the group's head").toBe(false);
      await expect(store.unit(asAlice(), (unit) => unit.on(group.id))).rejects.toThrow(
        "a unit reaches only the groups its person is a member of",
      );
    });

    test("removing a person from the organization waits for a unit that holds the head of a group of theirs", async () => {
      // An organization of its own, so that its removed person is nobody's list but its own.
      const leaver = await person(store, ids, "test:leaver");
      const group = { id: ids.uuid(), name: "person-removal-race" };
      await store.directory.createGroup(leaver.orgId, group);
      await store.directory.addMember(leaver.orgId, group.id, leaver.principalId);
      const early = await removedWhileHeld(targetOf(leaver, clock.now()), group.id, (on) =>
        on.directory.removePerson(leaver.orgId, leaver.principalId, clock.now()),
      );
      expect(early, "the removal went through while a unit held the group's head").toBe(false);
      expect(await store.directory.callerOf(leaver.orgId, leaver.principalId)).toBeNull();
    });

    test("a unit that waited behind a removal of its person is refused once let through", async () => {
      const group = { id: ids.uuid(), name: "removal-order" };
      await store.directory.createGroup(alice.orgId, group);
      for (const one of [alice, carol])
        await store.directory.addMember(alice.orgId, group.id, one.principalId);
      // Carol's unit holds the head; the removal of alice queues behind it, and alice's own unit
      // behind that. Whether membership is read before the head is held or after it decides which.
      const [, late] = await holdingHead(
        targetOf(carol, clock.now()),
        group.id,
        async (watching) => {
          const removal = watching.store.directory.removeMember(
            alice.orgId,
            group.id,
            alice.principalId,
          );
          await watching.waiting(1);
          const writing = store
            .unit(asAlice(), (unit) => unit.on(group.id))
            .then(
              () => "let in",
              (error: Error) => error.message,
            );
          // The embedded store has one connection and no order of locks: nothing more to wait for.
          if (database !== null) await watching.waiting(2);
          return [removal, writing];
        },
      );
      expect(late).toBe("a unit reaches only the groups its person is a member of");
    });

    test("a hand-over makes one administrator at a time, and is refused, with nothing changed, for a person who is not there or not the administrator", async () => {
      const owner = await person(store, ids, "test:handover-owner");
      const next = await addedTo(owner, "test:handover-next");
      const third = await addedTo(owner, "test:handover-third");
      const gone = await addedTo(owner, "test:handover-gone");
      await store.directory.removePerson(owner.orgId, gone.principalId, clock.now());
      const administrators = async () =>
        (await store.directory.people(owner.orgId))
          .filter((one) => one.administrator)
          .map((one) => one.id);
      expect(await administrators()).toEqual([owner.principalId]);
      for (const [from, to] of [
        [owner.principalId, gone.principalId],
        [owner.principalId, ids.uuid()],
        [next.principalId, owner.principalId],
        [next.principalId, third.principalId],
      ]) {
        expect(await store.directory.handOver(owner.orgId, from ?? "", to ?? "")).toBe(false);
        expect(await administrators()).toEqual([owner.principalId]);
      }
      expect(await store.directory.handOver(owner.orgId, owner.principalId, next.principalId)).toBe(
        true,
      );
      expect(await administrators()).toEqual([next.principalId]);
    });

    test("a unit takes the heads of groups in the order of their ids, and refuses the reverse", async () => {
      const [first, second] = [
        { id: ids.uuid(), name: "order-first" },
        { id: ids.uuid(), name: "order-second" },
      ];
      for (const group of [first, second]) {
        await store.directory.createGroup(alice.orgId, group);
        await store.directory.addMember(alice.orgId, group.id, alice.principalId);
      }
      await expect(
        store.unit(asAlice(), async (unit) => {
          await unit.on(first.id);
          await unit.on(second.id);
        }),
      ).resolves.toBeUndefined();
      await expect(
        store.unit(asAlice(), async (unit) => {
          await unit.on(second.id);
          await unit.on(first.id);
        }),
      ).rejects.toThrow("a unit takes the heads of groups in the order of their ids");
    });
  });
}
