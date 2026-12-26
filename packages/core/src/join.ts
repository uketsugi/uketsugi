/**
 * A person who already uses the service joins a team by the link of its administrator, where
 * people sign in through a provider. The Join page shows what the link is (`lookAtInvitation`,
 * which changes nothing) and the person's press joins them (`joinTeam`): everything that is theirs
 * alone goes with them, as it goes when they leave (`leaveTeam`), and what they shared stays.
 */
import type { JoinLook, JoinRequest } from "@uketsugi/contracts";
import type { Caller } from "./domain.ts";
import { invalidInput, MemoryMoved, ToolFailure, type FailureText } from "./failure.ts";
import { sha256Hex } from "./hash.ts";
import { chosenName, sameName, stillHere, UNNAMED } from "./identity.ts";
import type { CorePorts } from "./ports.ts";
import type { Joined, Joining } from "./store-port.ts";
import { chooseTreatment } from "./usecases/sharing.ts";

type Ports = Pick<CorePorts, "store" | "clock" | "ids" | "embedder">;

/** How many times a project shared by the person in the meantime is brought home again before the join gives up. */
const ATTEMPTS = 3;

/** What a link is, as far as the organization it is to can say. */
interface Link {
  readonly orgId: string | null;
  /** The name of the administrator whose team it is; null when the team is not there. */
  readonly team: string | null;
  readonly people: number;
  readonly state: "open" | "gone" | "used" | "expired";
  readonly expiresAt: Date | null;
}

/** The sentences that say why a person cannot join, and what to do. */
const SAYS = {
  gone: () => "This link does not work. Ask for a new one.",
  used: () => "This link has already been used, and each link works once. Ask for a new one.",
  expired: (on: Date) =>
    `This link stopped working on ${on.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}. Ask for a new one.`,
  already: (team: string) => `You are already in ${team}'s team.`,
  member: (team: string) =>
    `You are already in ${team}'s team, and you can be in only one at a time. To join this one, leave ${team}'s team on the Groups page, then open this link again.`,
  full: (team: string) =>
    `${team}’s team has no free seat for you. ${team} can add one on the Plan page, and this link will work then.`,
  runs: (others: number) =>
    `You are the administrator of a team with ${others} other ${others === 1 ? "person" : "people"} in it. To join this one, hand your team over to one of them on the Groups page and leave it, then open this link again.`,
} as const;

/**
 * Whether the person who made an invitation may still invite. An edition that can end that (the
 * operator cutting somebody off) says so here; a link of one who may not is a link that does not
 * work. Left out, everybody may.
 */
export type Holds = (
  inviter: { orgId: string; principalId: string },
  /** The store's own handle on the join's transaction, when it is asked inside one: read through it, and no other connection is taken. */
  using?: unknown,
) => Promise<boolean>;

/**
 * What an edition that charges for seats asks of a join, beside who may invite (`Edition.joining`).
 * Each is left out where the edition has nothing to say.
 */
export interface JoinTerms {
  readonly holds?: Holds;
  /**
   * Whether the team has a seat for one more person, given how many are in it. Asked by the look,
   * and by the press under the move's locks, in the join's transaction (`using`, as for `Holds`).
   */
  readonly seat?: (team: { orgId: string; people: number }, using?: unknown) => Promise<boolean>;
  /**
   * What an administrator who has just made a link is told at once about who can use it, where
   * nobody can yet (no seat, no plan that has any) and where to buy; null where somebody can.
   */
  readonly invited?: (team: { orgId: string; people: number }) => Promise<string | null>;
  /** What joining ends for the person, in a sentence they read before they press; null where it ends nothing. */
  readonly ends?: (person: { orgId: string; principalId: string }) => Promise<string | null>;
  /** Writes down what joining ends, in the join's own transaction: the join stands or falls with it. */
  readonly joined?: Joining["joined"];
}

async function linkOf(ports: Ports, tokenHash: string, holds?: Holds): Promise<Link> {
  const { directory } = ports.store;
  const gone: Link = { orgId: null, team: null, people: 0, state: "gone", expiresAt: null };
  const invitation = await directory.invitation(tokenHash);
  if (invitation === null) return gone;
  if (
    holds !== undefined &&
    !(await holds({ orgId: invitation.orgId, principalId: invitation.createdBy }))
  ) {
    return gone;
  }
  const people = await directory.people(invitation.orgId);
  const administrator = people.find((person) => person.administrator);
  if (administrator === undefined) return gone;
  const state =
    invitation.usedAt !== null
      ? "used"
      : invitation.expiresAt.getTime() <= ports.clock.now().getTime()
        ? "expired"
        : "open";
  return {
    orgId: invitation.orgId,
    team: administrator.displayName,
    people: people.length,
    state,
    expiresAt: invitation.expiresAt,
  };
}

/** The sentence that says the link is of no use, or null when it is open. */
function ofTheLink(link: Link): string | null {
  switch (link.state) {
    case "open":
      return null;
    case "expired":
      return SAYS.expired(link.expiresAt ?? new Date(0));
    default:
      return SAYS[link.state]();
  }
}

/** What stops the caller, from the rows: their being in the team already, where they are now, or the link. */
async function blockedBy(
  ports: Ports,
  caller: Caller,
  link: Link,
  terms: JoinTerms,
): Promise<string | null> {
  if (link.orgId === caller.orgId && link.team !== null) return SAYS.already(link.team);
  const people = await ports.store.directory.people(caller.orgId);
  const me = people.find((person) => person.id === caller.principalId);
  if (me === undefined) throw new MemoryMoved();
  if (!me.administrator) {
    const leader = people.find((person) => person.administrator);
    return SAYS.member(leader?.displayName ?? "another");
  }
  if (people.length > 1) return SAYS.runs(people.length - 1);
  const closed = ofTheLink(link);
  if (closed !== null || link.orgId === null || link.team === null) return closed;
  const room = await terms.seat?.({ orgId: link.orgId, people: link.people });
  return room === false ? SAYS.full(link.team) : null;
}

/** What the Join page shows of the invitation to the person who opened it. Nothing is changed. */
export async function lookAtInvitation(
  ports: Ports,
  caller: Caller,
  input: JoinRequest,
  terms: JoinTerms = {},
): Promise<JoinLook> {
  await stillHere(ports, caller);
  const link = await linkOf(ports, await sha256Hex(input.invitation), terms.holds);
  const refusal = await blockedBy(ports, caller, link, terms);
  const gone = await ports.store.directory.unreadableAfterJoin(caller.orgId, caller.principalId);
  return {
    team: link.team,
    people: link.people,
    your_name: sameName(caller.displayName, UNNAMED) ? null : caller.displayName,
    unreadable_facts: refusal === null ? gone : 0,
    ends: refusal === null ? ((await terms.ends?.(caller)) ?? null) : null,
    refusal,
  };
}

/** The name the person gives for the team: one the page asked for, or the one they are called by. */
function nameFor(caller: Caller, given: string | undefined): string {
  const next = "Give the name your teammates know you by, then join.";
  const name = (given ?? caller.displayName).trim();
  if (name === "" || sameName(name, UNNAMED)) {
    throw invalidInput(
      "Your teammates do not know what to call you yet, and a name is needed first.",
      next,
    );
  }
  return chosenName(name, next);
}

/** Every project of the person's that is shared with a group of their own is private again, which takes back what they shared. */
async function bringHome(ports: Ports, caller: Caller): Promise<void> {
  const mine = await ports.store.projects.listOf(caller.orgId, caller.principalId);
  for (const project of mine.filter((one) => one.choice?.groupId != null)) {
    // The word for how a person is added is asked only of a person with no group, and this one has.
    await chooseTreatment(ports, caller, { project: project.key, treatment: "private" }, "");
  }
}

function refused(
  code: "forbidden" | "not_found" | "conflict",
  what: string,
  meaning: string,
  next: string,
): ToolFailure {
  const text: FailureText = { what, meaning, next };
  return new ToolFailure(code, text);
}

/**
 * A refusal that came after the person's shares went home, which only a change between the two
 * steps (the link spent, a name taken) can cause: it says so, since this once something changed.
 */
function homeFirst(failure: ToolFailure, brought: boolean): ToolFailure {
  if (!brought) return failure;
  const { what, next } = failure.text;
  return new ToolFailure(failure.code, {
    what,
    meaning:
      "Your shared projects were made private first, as joining takes them home; nothing else was changed.",
    next,
  });
}

/** The failure for what the store answered; undefined for an answer that is not a refusal. */
async function failureOf(
  ports: Ports,
  tokenHash: string,
  answer: Joined,
): Promise<ToolFailure | undefined> {
  const reload = "Reload the page to see where things stand.";
  const none = "Nothing was changed.";
  switch (answer.outcome) {
    case "moved":
      return new MemoryMoved();
    case "gone":
      return refused("not_found", SAYS.gone(), none, reload);
    case "used":
      return refused("forbidden", SAYS.used(), none, reload);
    case "expired":
      return refused(
        "forbidden",
        ofTheLink(await linkOf(ports, tokenHash)) ?? SAYS.gone(),
        none,
        reload,
      );
    case "member":
      return refused("forbidden", SAYS.member(answer.administrator), none, reload);
    case "runs":
      return refused("forbidden", SAYS.runs(answer.others), none, reload);
    case "full":
      return refused("forbidden", SAYS.full(answer.administrator), none, reload);
    case "named":
      return refused(
        "conflict",
        `Someone in this team is already called ${answer.holder}.`,
        none,
        "Choose another name.",
      );
    default:
      return undefined;
  }
}

/**
 * The person joins the team the invitation is to, in `everyone`, and is returned as they are
 * there; `already` when they were in it before this press (a second press of the same button).
 */
export async function joinTeam(
  ports: Ports,
  caller: Caller,
  input: JoinRequest,
  terms: JoinTerms = {},
): Promise<{ readonly caller: Caller; readonly already: boolean }> {
  const name = nameFor(caller, input.name);
  const tokenHash = await sha256Hex(input.invitation);
  // A project shared with a group is brought home only once nothing else stands in the way: a
  // press that is refused for any other reason changes nothing, shares included.
  let answer: Joined = { outcome: "shared" };
  let brought = false;
  for (let attempt = 0; attempt <= ATTEMPTS && answer.outcome === "shared"; attempt += 1) {
    if (attempt > 0) {
      await bringHome(ports, caller);
      brought = true;
    }
    answer = await ports.store.directory.join({
      orgId: caller.orgId,
      principalId: caller.principalId,
      tokenHash,
      name,
      taken: (other) => sameName(other, name),
      ...(terms.holds === undefined ? {} : { holds: terms.holds }),
      ...(terms.seat === undefined ? {} : { seat: terms.seat }),
      ...(terms.joined === undefined ? {} : { joined: terms.joined }),
      at: ports.clock.now(),
      everyoneId: ports.ids.uuid(),
      id: () => ports.ids.uuid(),
    });
  }
  if (answer.outcome === "shared") {
    throw refused(
      "conflict",
      "A project of yours was shared again while you were joining.",
      "Nothing was changed.",
      "Keep your projects private, then join.",
    );
  }
  const failure = await failureOf(ports, tokenHash, answer);
  if (failure !== undefined) throw homeFirst(failure, brought);
  const invitation = await ports.store.directory.invitation(tokenHash);
  const now =
    invitation === null
      ? null
      : await ports.store.directory.callerOf(invitation.orgId, caller.principalId);
  if (now === null)
    throw new Error(`the person ${caller.principalId} was not found where they joined`);
  return { caller: now, already: answer.outcome === "already" };
}
