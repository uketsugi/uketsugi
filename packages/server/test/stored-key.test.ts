/** A project made under a rule an earlier release had stays readable by those who can see it, and is nothing to anybody else. */
import { deleteProject, listFacts, makeInvitation, type Caller } from "@uketsugi/core";
import {
  closedAfterEach,
  fakeUuid,
  joinedBy,
  sampleEvent,
  sampleFactContent,
  targetOf,
} from "@uketsugi/testkit";
import { expect, test } from "vitest";
import { openLocalPorts } from "../src/index.ts";

const closing = closedAfterEach();

/** What the call came to, in the words it was refused in, or its facts. */
async function listed(
  local: Awaited<ReturnType<typeof openLocalPorts>>,
  who: Caller,
  project: string,
) {
  try {
    return (await listFacts(local.ports, who, { project, limit: 10 })).facts.map((f) => f.claim);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

test.each(["example.com/owner/..", "a..b/owner/name"])(
  "a stored project whose key %j the rule now refuses is listed for who can see it, and is a key nobody holds to anybody else",
  async (key) => {
    const local = await openLocalPorts({});
    closing.push(() => local.close());
    const { owner, ports } = local;
    await ports.store.projects.ensure(owner.orgId, owner.principalId, { kind: "repository", key });
    const id = fakeUuid(1, 1);
    await ports.store.unit(targetOf(owner, new Date("2026-01-01T00:00:00Z")), async (unit) => {
      const content = sampleFactContent("Kept under the old rule");
      await unit.facts.insert({
        id,
        project: key,
        author: owner.principalId,
        content,
        vector: null,
      });
      await unit.append(sampleEvent(id, owner.principalId));
    });
    await ports.store.projects.choose(owner.orgId, owner.principalId, key, null);
    const { secret } = await makeInvitation(ports, owner, { name: "owner" });
    const guest = await joinedBy(ports, secret, { displayName: "guest", subject: "test:guest" });

    expect(await listed(local, owner, key)).toEqual(["Kept under the old rule"]);
    const seen = await listed(local, guest, key);
    const nobody = await listed(local, guest, key.replace("owner", "nobody"));
    expect(typeof seen).toBe("string");
    expect(seen).toBe(nobody);

    // Its person can still delete it, from the page's own call.
    const gone = await deleteProject(ports, owner, { project: key });
    expect(gone.project).toBe(key);
    expect(await listed(local, owner, key)).toBe(nobody);
  },
);
