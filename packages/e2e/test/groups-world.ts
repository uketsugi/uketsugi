/**
 * What the group cases stand on: the use-case world made an organization of three. Ann made it and
 * is its administrator; Bob and Cy were added after her; `design` is Ann and Bob.
 */
import {
  addToGroup,
  chooseTreatment,
  createNamedProject,
  createTokenIdentity,
  invitePerson,
  makeGroup,
  type Caller,
  type CorePorts,
} from "@uketsugi/core";
import type { ToolCaller } from "@uketsugi/testkit";
import { beforeAll } from "vitest";
import { ADD_PERSON, sharedWorld } from "./sharing-world.ts";
import type { World } from "./use-case-world.ts";

export const P = (n: number) => `github.com/acme/groups-${n}`;
export const CLAIM = "The ledger table is read by name by billing";

export interface Groups {
  readonly ports: CorePorts;
  /** Each person as last read: `again` reads them as the store knows them now. */
  ann: Caller;
  bob: Caller;
  cy: Caller;
  readonly again: (who: Caller) => Promise<Caller>;
  readonly calls: (who: Caller, project: string) => ToolCaller;
  readonly choose: (
    who: Caller,
    project: string,
    group?: string,
  ) => ReturnType<typeof chooseTreatment>;
  readonly claimsOf: (who: Caller, project: string) => Promise<string[]>;
  /** A group of Ann and Bob, and the project `<owner>/<slug>` Ann made for it; both read as the store knows them now. */
  readonly flat: (name: string, slug: string) => Promise<{ ann: Caller; bob: Caller; key: string }>;
}

export function groupsWorld(w: World): Groups {
  const shared = sharedWorld(w);
  const again = async (who: Caller): Promise<Caller> => {
    const found = await shared.ports.store.directory.callerOf(who.orgId, who.principalId);
    if (found === null) throw new Error(`${who.displayName} is not a person here`);
    return found;
  };
  const world: Groups = {
    get ports() {
      return shared.ports;
    },
    ann: undefined as unknown as Caller,
    bob: undefined as unknown as Caller,
    cy: undefined as unknown as Caller,
    again,
    calls: shared.calls,
    choose: async (who, project, group) =>
      chooseTreatment(
        shared.ports,
        await again(who),
        {
          project,
          treatment: "shared",
          ...(group === undefined ? {} : { group }),
        },
        ADD_PERSON,
      ),
    async flat(name, slug) {
      await makeGroup(shared.ports, world.ann, { name });
      for (const person of [world.ann, world.bob]) {
        await addToGroup(shared.ports, world.ann, name, { person: person.principalId });
      }
      const [ann, bob] = [await again(world.ann), await again(world.bob)];
      const { key } = await createNamedProject(shared.ports, ann, { slug, group: name });
      return { ann, bob, key };
    },
    async claimsOf(who, project) {
      const found = await shared.calls(who, project)("search_facts", { query: "ledger table" });
      return found.facts.map((fact) => fact.claim);
    },
  };
  beforeAll(async () => {
    const { ports } = shared;
    const cyy = await invitePerson(ports, w.owner, { name: "cy", operator_name: "ann" });
    world.ann = shared.ann;
    world.bob = shared.bob;
    world.cy = await createTokenIdentity(ports).authenticate(cyy.issued[0]?.secret);
    await makeGroup(ports, world.ann, { name: "design" });
    for (const person of [world.ann, world.bob])
      await addToGroup(ports, world.ann, "design", { person: person.principalId });
    world.ann = await again(world.ann);
    world.bob = await again(world.bob);
  });
  return world;
}
