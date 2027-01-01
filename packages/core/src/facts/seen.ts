/**
 * Who can see a fact, as a page or a result says it to its author, and what its author may show of
 * it: the facts' own rules (`heldBack`, `mayHearQuote`, `offerOf`) read outside any unit. A result
 * says it to an agent in one sentence; a page says it to the person in the fact's own page.
 */
import type { PrivateBecause, ShowableList, Showing } from "@uketsugi/contracts";
import { scopeOf } from "../context.ts";
import { EVERYONE, sharedWithWords } from "@uketsugi/contracts";
import type { Caller, Fact, Group, ReadScope } from "../domain.ts";

import {
  audienceOf,
  canShare,
  groupOf,
  heldBack,
  namedGroup,
  standingOf,
  type HeldBack,
  type OwnAlone,
} from "../sharing.ts";
import type { CorePorts } from "../ports.ts";
import { hasPersonQuote, restsOn, restsOnWord } from "./citations.ts";
import { isReleased } from "./hearing.ts";
import { isLive } from "./duplicates.ts";
import { offerOf, type Offer } from "./showing.ts";

type Ports = Pick<CorePorts, "store">;

/** The reader's own audience as a scope, and how to find which facts are in it. */
function own(ports: Ports, reader: Caller): { mine: ReadScope; ownAlone: OwnAlone } {
  const mine = { orgId: reader.orgId, audienceIds: [reader.privateAudienceId] };
  return { mine, ownAlone: (ids) => ports.store.facts.getMany(mine, ids) };
}

/** How the reader treats the fact's project; null where there is nobody to share with. */
async function standingFor(ports: Ports, reader: Caller, fact: Fact) {
  return canShare(reader) ? standingOf(ports, reader, fact.project) : null;
}

/** What is kept from others, and from whom, for a fact its author reads: the rule, and the group the project is shared with. */
interface Held {
  readonly because: PrivateBecause;
  readonly group: Group | null;
  /** Whether what it rests on is a file or a document of its person's and not their word. */
  readonly onFile?: boolean;
  /** For a model's fact: what would still hold it back once it is checked. */
  readonly then?: HeldBack | null;
}

/**
 * Why a fact is the reader's alone, as a page or a result tells them: read outside any unit, by
 * the rule that placed it. Null for a fact others see, one something has replaced (it goes where
 * the fact that replaced it goes), and on a host with one person, where nothing is asked.
 */
async function heldFor(ports: Ports, reader: Caller, fact: Fact): Promise<Held | null> {
  const alone = fact.audienceId === reader.privateAudienceId;
  const standing = await standingFor(ports, reader, fact);
  if (standing === null || !alone || !isLive(fact)) return null;
  const { treatment, group } = standing;
  if (treatment !== "shared" || group === null) return { because: "project", group };
  const { mine, ownAlone } = own(ports, reader);
  const behind = await ports.store.facts.behind(mine, fact.id);
  const because = await heldBack(fact, behind, ownAlone, group.id);
  const onFile = restsOn(fact) === "theirs";
  if (because !== "model_unchecked") return because === null ? null : { because, group, onFile };
  const checked = { ...fact, status: "confirmed" as const };
  return { because, group, onFile, then: await heldBack(checked, behind, ownAlone, group.id) };
}

export async function privateBecause(
  ports: Ports,
  reader: Caller,
  fact: Fact,
): Promise<PrivateBecause | null> {
  return (await heldFor(ports, reader, fact))?.because ?? null;
}

/** What the reader's person may do with their own fact: the offer, and who the project is shared with. */
async function offerFor(
  ports: Ports,
  reader: Caller,
  fact: Fact,
): Promise<{ offer: Offer; group: Group } | null> {
  const standing = await standingFor(ports, reader, fact);
  if (standing === null || fact.author !== reader.principalId) return null;
  const { treatment, group } = standing;
  if (treatment !== "shared" || group === null) return null;
  const offer = await offerOf(
    fact,
    await ports.store.facts.behind(scopeOf(reader), fact.id),
    own(ports, reader).ownAlone,
    groupOf(reader, fact) !== null,
    group.id,
  );
  return offer === null ? null : { offer, group };
}

/** The fact page's question or its way back: what the person may show of their fact, with the text they would show. */
export async function showingOf(ports: Ports, reader: Caller, fact: Fact): Promise<Showing | null> {
  const found = await offerFor(ports, reader, fact);
  if (found === null) return null;
  const { offer, group } = found;
  return {
    state: offer.state,
    kind: offer.kind,
    group: group.name === EVERYONE ? sharedWithWords(group.name) : group.name,
    token: offer.token,
    said: offer.said,
    ...(offer.state === "shown" && fact.shownAt !== null
      ? { shown_at: fact.shownAt.toISOString() }
      : {}),
    merged: offer.merged,
    released: offer.released,
    words: offer.words,
    ...(offer.contact ? { holds_contact: true } : {}),
  };
}

/** A fact of the reader's that only they read and could show to the group, as the list of what to show has it; null for any other. */
export async function showableOf(
  ports: Ports,
  reader: Caller,
  fact: Fact,
): Promise<ShowableList["facts"][number] | null> {
  const showing = await showingOf(ports, reader, fact);
  if (showing?.state !== "offer" || showing.kind !== "fact") return null;
  const held = await heldFor(ports, reader, fact);
  const because = held?.because;
  if (because !== "no_source" && because !== "merged_word" && because !== "has_contact")
    return null;
  return {
    id: fact.id,
    showing,
    because,
    ...(held?.onFile === true ? { on_file: true } : {}),
    // Words another person's, or a number or an address, are not shown with a choice of all.
    look_first: because !== "no_source" || showing.holds_contact === true,
  };
}

/** The words an agent is told, once, of a fact that only its person sees, and of what only they can do about it. */
const WORDS_OF: Record<
  HeldBack,
  (to: string, showable: boolean, then?: HeldBack | null, onFile?: boolean) => string
> = {
  model_unchecked: (to, showable, then = null, onFile) => {
    const check = `a model wrote it and nobody has checked it. Check it against what it cites and confirm it with update_fact`;
    if (then === null) return `${check}, and ${to} can see it.`;
    return `${check}. Even then only your person can see it, because ${WORDS_OF[then](to, showable, null, onFile)}`;
  },
  no_source: (to, showable, _then, onFile) =>
    showable
      ? `it rests on ${onFile === true ? "a file or a document that only they can open" : "what they told you"}. They can show it to ${to} from the fact's page on the dashboard. You cannot do it for them.`
      : `nobody else can open what it cites. If a file, a commit or a public page says the same, add it as a citation and ${to} can see the fact.`,
  cites_private: (to) =>
    `it cites a fact of theirs that only they can see. When that fact is shared, or this one stops citing it, ${to} can see this one.`,
  merged_word: (to, showable) =>
    showable
      ? `a duplicate merged into it rests on what they told you. They can show it to ${to} from the fact's page on the dashboard. You cannot do it for them.`
      : `a duplicate merged into it has nothing anyone else can open to check it. Your person can redact that duplicate, or undo the merge on the dashboard's Activity page, and then ${to} can see this fact.`,
  has_contact: (to, showable) =>
    showable
      ? `it holds a phone number or an e-mail address. They can show it to ${to} from the fact's page on the dashboard. You cannot do it for them.`
      : `it holds a phone number or an e-mail address, which only they can show to ${to}, and something else keeps it from them as well.`,
};

/** What a shared fact says of the words of its person in it, which no one else is given until they show them. */
export const HIDDEN_QUOTE = "The words you quoted from a person are hidden from everyone else.";

/**
 * Who can see a fact, as a result that stores or shows it says on a server with several people:
 * a project's treatment says what its person shares there, not where one fact is. `private_because`
 * is one sentence for the agent: why only its person sees the fact and what can be done, or what
 * of a shared fact is hidden. Nothing on a host with one person.
 */
export async function seenBy(
  ports: Ports,
  reader: Caller,
  id: string,
): Promise<{ audience?: "private" | "shared"; group?: string; private_because?: string }> {
  if (!canShare(reader)) return {};
  const fact = await ports.store.facts.get(scopeOf(reader), id);
  if (fact === null) return {};
  const group = groupOf(reader, fact);
  // `everyone` is the group a server always had, and is not named.
  if (group !== null) {
    const hidden =
      hasPersonQuote(fact) &&
      fact.author === reader.principalId &&
      fact.citations.some(
        ({ citation }) =>
          citation.kind === "person" &&
          citation.quote !== undefined &&
          !isReleased(fact, group.id, citation),
      );
    return {
      audience: "shared",
      ...namedGroup(group),
      ...(hidden ? { private_because: HIDDEN_QUOTE } : {}),
    };
  }
  const held = await heldFor(ports, reader, fact);
  if (held === null) return { audience: audienceOf(reader, fact) };
  const offered = (await offerFor(ports, reader, fact))?.offer.kind === "fact";
  // A model's fact is shown, once checked, as what it rests on says: on the person's word alone, by them.
  const onWord = held.then === "no_source" && restsOnWord(fact);
  return { audience: "private", private_because: sentenceOf(held, offered || onWord) };
}

export function sentenceOf({ because, group, then, onFile }: Held, showable: boolean): string {
  if (because === "project" || group === null) {
    return "This project is private for your person, so only your person can see this fact. They can share the project on the dashboard's Projects page.";
  }
  const to = sharedWithWords(group.name);
  return `This project is shared with ${to}, but only your person can see this fact, because ${WORDS_OF[because](to, showable, then, onFile)}`;
}
