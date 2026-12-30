/** What a person's joining a team is asked, and what it comes to: the store's side of `joinTeam`. */

/** What a joining left behind: the organization the person came from, and where they are now. */
export interface Left {
  readonly from: string;
  readonly to: string;
  readonly principalId: string;
  readonly at: Date;
}

declare const open: unique symbol;

/** The store's own handle on a join's transaction: only the store that gave it can read it. */
export interface Transaction {
  readonly [open]: true;
}

/**
 * What an edition that charges for seats says to a join (`Edition.joining`), each left out where
 * it has nothing to say. Asked by the look without a `using`, and by the press under the move's
 * locks with the join's transaction: read through it, and no other connection is taken.
 */
export interface JoinHooks {
  /** Whether the person who made an invitation may still invite: a link of one who may not does not work. */
  readonly holds?: (
    inviter: { orgId: string; principalId: string },
    using?: Transaction,
  ) => Promise<boolean>;
  /** Whether the team has a seat for one more person, given how many are in it. */
  readonly seat?: (
    team: { orgId: string; people: number },
    using?: Transaction,
  ) => Promise<boolean>;
  /** What the edition does of its own once the person is in, in the join's own transaction: the join stands or falls with it. */
  readonly joined?: (change: Left, using: Transaction) => Promise<void>;
}

/** A person's joining the team an invitation is to (`DirectoryRepo.join`). */
export interface Joining extends JoinHooks {
  /** The organization the caller is in: their own, where they are alone. */
  readonly orgId: string;
  readonly principalId: string;
  /** The invitation secret's SHA-256, in hex. */
  readonly tokenHash: string;
  /** What they are called in the team. */
  readonly name: string;
  /** Whether another person of the team has the name the joiner gave. */
  readonly taken: (other: string) => boolean;
  readonly at: Date;
  /** The id of the team's group `everyone`, if the join makes it. */
  readonly everyoneId: string;
  /** Ids for what the join writes: flags on facts whose source moved or stayed. */
  readonly id: () => string;
}

/** What a joining came to; all but `joined` changed nothing. */
export type Joined =
  | { readonly outcome: "joined" }
  /** They are in the team already. */
  | { readonly outcome: "already" }
  /** The caller named an organization the person has left: send the call again. */
  | { readonly outcome: "moved" }
  /** The team is gone, or the link never was one. */
  | { readonly outcome: "gone" | "used" | "expired" }
  /** A project of theirs is shared with a group of their own: it is brought home first. */
  | { readonly outcome: "shared" }
  /** They are a member of another team, whose administrator is named. */
  | { readonly outcome: "member"; readonly administrator: string }
  /** They run a team that has other people. */
  | { readonly outcome: "runs"; readonly others: number }
  /** A person of the team has the name they gave. */
  | { readonly outcome: "named"; readonly holder: string }
  /** The team has no seat for one more person; its administrator is named. */
  | { readonly outcome: "full"; readonly administrator: string };
