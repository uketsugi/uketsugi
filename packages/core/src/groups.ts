/**
 * Groups: the people of one organization a project can be shared with, and how people come into an
 * organization on a server that signs people in through a provider. An organization's
 * administrator is the person who made it; only they make a group, say who is
 * in it, and invite someone, because who may read another person's work is a decision about the
 * roster and not each person's own. Every person is in `everyone`, which cannot be left except
 * by being removed from the organization.
 */
import type {
  AdministratorHandover,
  GroupChanged,
  GroupList,
  GroupMember,
  GroupNamed,
  JoinLink,
  JoinLinkRequest,
} from "@uketsugi/contracts";
import { DAY_MS, oneLine, unreadable } from "@uketsugi/contracts";
import { EVERYONE, type Caller, type Group } from "./domain.ts";
import { forbidden, invalidInput, ToolFailure } from "./failure.ts";
import { idOf } from "./identity.ts";
import { sha256Hex, toHex } from "./hash.ts";
import { leaveOrganization, removePerson, requireName, shownTo, stillHere } from "./identity.ts";
import type { CorePorts } from "./ports.ts";
import type { JoinTerms } from "./join.ts";
import type { GroupMembers } from "./store-port.ts";

type Ports = Pick<CorePorts, "store" | "clock" | "ids">;

/** How long an invitation can be used after it was made. */
export const INVITATION_DAYS = 7;

/** The person who made the organization. */
async function administratorOf(ports: Ports, caller: Caller): Promise<string | undefined> {
  return (await ports.store.directory.people(caller.orgId)).find((person) => person.administrator)
    ?.id;
}

async function requireAdministrator(ports: Ports, caller: Caller): Promise<void> {
  if ((await administratorOf(ports, caller)) === caller.principalId) return;
  throw forbidden(
    "Only the person who made this organization makes groups and says who is in them.",
    "Ask them; what you can do is choose, for each project, which of your groups it is shared with.",
  );
}

async function viewOf(
  ports: Ports,
  caller: Caller,
  group: GroupMembers,
): Promise<GroupChanged["group"]> {
  const named = [...group.members, ...(group.additions ?? []).map((one) => one.by)];
  const names = await ports.store.directory.names(caller.orgId, named);
  const nameOf = (id: string) => shownTo(caller, id, names.get(id) ?? id);
  const added = group.additions ?? [];
  const known = (id: string) => ({ id, name: nameOf(id) });
  return {
    name: group.name,
    mine: group.members.includes(caller.principalId),
    members: group.members.map(known),
    ...(added.length === 0
      ? {}
      : {
          additions: added.map((one) => ({
            person: known(one.person),
            by: known(one.by),
            at: one.at.toISOString(),
          })),
        }),
  };
}

/**
 * Hands the organization to another of its people: they are its administrator from then on and
 * the caller is not. Only the administrator does it, and only to a person who is there. The
 * groups as the caller now sees them are returned.
 */
export async function handOver(
  ports: Ports,
  caller: Caller,
  input: AdministratorHandover,
): Promise<GroupList> {
  await requireAdministrator(ports, caller);
  const person = await personIn(ports, caller, input.person);
  if (person === caller.principalId) {
    throw invalidInput(
      "You are the administrator of this organization already.",
      "Choose another person to hand it to.",
    );
  }
  if (!(await ports.store.directory.handOver(caller.orgId, caller.principalId, person))) {
    throw forbidden("The organization was not handed over.", "Reload the page and try again.");
  }
  return listGroups(ports, caller);
}

/** The groups the person is in; the administrator sees every group, and everyone they could add. */
export async function listGroups(ports: Ports, caller: Caller): Promise<GroupList> {
  await stillHere(ports, caller);
  const administrator = (await administratorOf(ports, caller)) === caller.principalId;
  const mine = new Set(caller.groups.map((group) => group.id));
  const all = await ports.store.directory.groups(caller.orgId);
  const shown = all.filter((group) => administrator || mine.has(group.id));
  const people = administrator
    ? (await ports.store.directory.people(caller.orgId)).map((person) => ({
        id: person.id,
        name: shownTo(caller, person.id, person.displayName),
      }))
    : [];
  return {
    groups: await Promise.all(shown.map((group) => viewOf(ports, caller, group))),
    people,
    administrator,
    you: caller.principalId,
  };
}

/** A group of the organization by its name, as the administrator names it. */
async function groupNamed(ports: Ports, caller: Caller, name: string): Promise<GroupMembers> {
  const wanted = idOf(name);
  const found = (await ports.store.directory.groups(caller.orgId)).find(
    (group) => group.name.toLowerCase() === wanted,
  );
  if (found === undefined) {
    throw new ToolFailure("not_found", {
      what: `This organization has no group called ${name}.`,
      meaning: "Nothing was changed.",
      next: "Make the group first, or name one of the groups listed.",
    });
  }
  return found;
}

export async function makeGroup(
  ports: Ports,
  caller: Caller,
  input: GroupNamed,
): Promise<GroupChanged> {
  await requireAdministrator(ports, caller);
  const name = input.name.trim();
  const group: Group = { id: ports.ids.uuid(), name };
  const taken = (await ports.store.directory.groups(caller.orgId)).some(
    (other) => other.name.toLowerCase() === name.toLowerCase(),
  );
  const reserved = name.toLowerCase() === EVERYONE;
  if (
    name === "" ||
    unreadable(name) ||
    reserved ||
    taken ||
    !(await ports.store.directory.createGroup(caller.orgId, group))
  ) {
    throw invalidInput(
      reserved
        ? `${EVERYONE} is every organization's own group.`
        : `"${oneLine(input.name)}" cannot name a new group.`,
      "Give the group a name of its own that no other group of this organization has.",
    );
  }
  // The person who makes a group is in it: nobody should have to add themself to their own.
  await ports.store.directory.addMember(caller.orgId, group.id, caller.principalId);
  return { group: await viewOf(ports, caller, { ...group, members: [caller.principalId] }) };
}

/** A person of the organization, by id, as the administrator names them. */
async function personIn(ports: Ports, caller: Caller, id: string): Promise<string> {
  const person = (await ports.store.directory.people(caller.orgId)).find(
    (listed) => listed.id === idOf(id),
  );
  if (person === undefined) {
    throw new ToolFailure("not_found", {
      what: `Nobody with the id ${id} is in this organization.`,
      meaning: "Nothing was changed.",
      next: "Choose a person from the list.",
    });
  }
  return person.id;
}

/** The group as its members now stand. */
async function membersOf(ports: Ports, caller: Caller, group: Group): Promise<GroupMembers> {
  const now = (await ports.store.directory.groups(caller.orgId)).find(
    (other) => other.id === group.id,
  );
  return now ?? { ...group, members: [] };
}

/**
 * A change the administrator makes to who is in a group: the group and the person of the
 * organization they name, the change itself, and the group as it then stands.
 */
async function changeGroup(
  ports: Ports,
  caller: Caller,
  names: { group: string; person: string },
  change: (group: GroupMembers, person: string) => Promise<void>,
): Promise<GroupChanged> {
  await requireAdministrator(ports, caller);
  const group = await groupNamed(ports, caller, names.group);
  await change(group, await personIn(ports, caller, names.person));
  return { group: await viewOf(ports, caller, await membersOf(ports, caller, group)) };
}

export function addToGroup(
  ports: Ports,
  caller: Caller,
  groupName: string,
  input: GroupMember,
): Promise<GroupChanged> {
  const names = { group: groupName, person: input.person };
  return changeGroup(ports, caller, names, (group, person) =>
    ports.store.directory.addMember(caller.orgId, group.id, person, {
      by: caller.principalId,
      at: ports.clock.now(),
    }),
  );
}

/**
 * Takes a person out of a group: they see none of its projects from then on, and what they
 * published there stays, under their name. Out of `everyone` is out of the organization: as
 * `ukt remove` does it, or, where people sign in through a provider (`moves`), by their leaving,
 * which takes what is theirs alone to an organization of their own.
 */
export function removeFromGroup(
  ports: Ports,
  caller: Caller,
  groupName: string,
  personId: string,
  moves: boolean,
): Promise<GroupChanged> {
  return changeGroup(
    ports,
    caller,
    { group: groupName, person: personId },
    async (group, person) => {
      if (person === caller.principalId) {
        throw invalidInput(
          "The person who made this organization cannot be taken out of its groups.",
          "Take someone else out.",
        );
      }
      if (group.name !== EVERYONE) {
        await ports.store.directory.removeMember(caller.orgId, group.id, person);
      } else if (moves) {
        const name =
          (await ports.store.directory.names(caller.orgId, [person])).get(person) ?? person;
        await leaveOrganization(ports, caller.orgId, { id: person, name, self: false });
      } else {
        await removePerson(ports, caller, person);
      }
    },
  );
}

/**
 * The caller leaves a group of theirs by themselves: they see none of its projects from then on,
 * as when the administrator takes them out, and what they wrote there stays under their name. The
 * administrator cannot leave a group that has others in it: the organization is handed to
 * another person first. `everyone` is left by leaving the team. The groups as the caller now
 * stands in them are returned.
 */
export async function leaveGroup(
  ports: Ports,
  caller: Caller,
  groupName: string,
): Promise<GroupList> {
  await stillHere(ports, caller);
  const wanted = idOf(groupName);
  const mine = caller.groups.find((group) => group.name.toLowerCase() === wanted);
  if (mine === undefined || mine.name === EVERYONE) {
    throw invalidInput(
      mine === undefined
        ? `You are not in a group called ${groupName}.`
        : `${EVERYONE} is every person's own group of this organization.`,
      mine === undefined
        ? "Choose one of your groups."
        : "To go, leave the team: where people sign in through a provider, the Groups page has the button.",
    );
  }
  const group = await membersOf(ports, caller, mine);
  if (
    (await administratorOf(ports, caller)) === caller.principalId &&
    group.members.some((member) => member !== caller.principalId)
  ) {
    throw forbidden(
      `You made this organization, so you cannot leave ${group.name} while others are in it.`,
      "Hand the organization to another of its people first, on the Groups page; then you can leave.",
    );
  }
  await ports.store.directory.removeMember(caller.orgId, group.id, caller.principalId);
  const remaining = caller.groups.filter((other) => other.id !== group.id);
  return listGroups(ports, { ...caller, groups: remaining });
}

/** The caller leaves their organization for one of their own, as they asked on the dashboard; they are returned as they are there. */
export function leaveTeam(ports: Ports, caller: Caller): Promise<Caller> {
  const { principalId: id, displayName: name } = caller;
  return leaveOrganization(ports, caller.orgId, { id, name, self: true });
}

/** The secret in an invitation's link begins so that a person can tell what it is. */
const INVITATION_PREFIX = "ukv_";
/** How many random bytes an invitation's secret is made of. */
const INVITATION_SECRET_BYTES = 24;
const INVITATION_SECRET = new RegExp(
  `^${INVITATION_PREFIX}[0-9a-f]{${INVITATION_SECRET_BYTES * 2}}$`,
);

/** Whether this is the shape of the secret in an invitation's link, before anything is asked of the store. */
export function isInvitationSecret(text: string): boolean {
  return INVITATION_SECRET.test(text);
}

/**
 * Makes an invitation to the caller's organization, as its administrator asks. The secret is
 * returned once and only its hash is kept. Nothing is sent: the administrator hands the link to
 * the person however they like. The teammates read the administrator's name beside what they
 * share, so one who has none yet gives it first, and without it no link is made. Where the
 * edition says nobody can use the link yet (`JoinTerms.invited`), the link is made and that is returned with it.
 */
export async function makeInvitation(
  ports: Ports,
  caller: Caller,
  input: JoinLinkRequest,
  terms: Pick<JoinTerms, "invited"> = {},
): Promise<{ secret: string } & Pick<JoinLink, "expires_at" | "note">> {
  await requireAdministrator(ports, caller);
  await requireName(ports, caller, input.name, "No invitation link was made.");
  const secret = `${INVITATION_PREFIX}${toHex(ports.ids.bytes(INVITATION_SECRET_BYTES))}`;
  const createdAt = ports.clock.now();
  const expiresAt = new Date(createdAt.getTime() + INVITATION_DAYS * DAY_MS);
  await ports.store.directory.addInvitation({
    orgId: caller.orgId,
    id: ports.ids.uuid(),
    tokenHash: await sha256Hex(secret),
    createdBy: caller.principalId,
    createdAt,
    expiresAt,
  });
  // The link is made whatever is said: an administrator may buy the seat after, and the link waits.
  const people = (await ports.store.directory.people(caller.orgId)).length;
  const note = await terms.invited?.({ orgId: caller.orgId, people });
  return { secret, expires_at: expiresAt.toISOString(), ...(note ? { note } : {}) };
}
