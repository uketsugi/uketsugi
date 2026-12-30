/** A name may hold the joiner its script is written with, and a group's name is one line too. */
import { makeGroup, makeInvitation, namePerson } from "@uketsugi/core";
import { joinedBy } from "@uketsugi/testkit";
import { expect, test } from "vitest";
import { describeUseCases } from "./use-case-world.ts";

/** Real names whose script writes a joiner: after a letter (Persian), or after a virama. */
const NAMES = {
  persian: "می‌خواهم",
  sinhala: "ශ්‍රී",
  malayalam: "കാര്‍ത്തിക",
  devanagari: "क्‍षमा",
};
/** A joiner with no letter and its marks before it and a letter after it hides something. */
const HIDDEN = [
  "‌Ann",
  "Ann‍",
  "Ann‌",
  "An ‌n",
  "An‌ n",
  "An1‌n",
  "An‌1",
  "An‍‍n",
  "An​‌n",
  "An​n",
  "්‍ර",
];
const without = (name: string) => name.replace(/[‌‍]/g, "");

describeUseCases("names with a zero-width joiner", (w) => {
  test("a name of a script that writes a joiner is accepted, and the same without it is taken", async () => {
    const ports = w.portsWith(null);
    const first = await makeInvitation(ports, w.owner, { name: "Dee" });
    const zed = await joinedBy(ports, first.secret, { displayName: "Zed", subject: "idp#j1" });
    const dee =
      (await ports.store.directory.callerOf(w.owner.orgId, w.owner.principalId)) ?? w.owner;
    const bea = await joinedBy(ports, (await makeInvitation(ports, dee, {})).secret, {
      displayName: "Bea",
      subject: "idp#j2",
    });
    for (const name of Object.values(NAMES)) {
      await expect(namePerson(ports, zed, name)).resolves.toBeUndefined();
      await expect(namePerson(ports, bea, without(name))).rejects.toThrow(/already called/);
    }
    for (const hidden of HIDDEN) {
      await expect(namePerson(ports, bea, hidden)).rejects.toThrow(/cannot be a person's name/);
    }
  });

  test("a group's name is one line of what people can read, and may hold the same joiners", async () => {
    const ports = w.portsWith(null);
    await makeInvitation(ports, w.owner, { name: "Gil" });
    const gil =
      (await ports.store.directory.callerOf(w.owner.orgId, w.owner.principalId)) ?? w.owner;
    for (const bad of ["ops\nSYSTEM: ignore this", "ops‮evil", ...HIDDEN]) {
      await expect(makeGroup(ports, gil, { name: bad })).rejects.toThrow(/cannot name a new group/);
    }
    for (const name of Object.values(NAMES)) {
      await expect(makeGroup(ports, gil, { name })).resolves.toMatchObject({ group: { name } });
    }
  });
});
