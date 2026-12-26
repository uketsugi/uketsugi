/** What a person's joining a team is asked, and what it comes to: the store's side of `joinTeam`. */

/** What a joining left behind: the organization the person came from, and where they are now. */
export interface Left {
  readonly from: string;
  readonly to: string;
  readonly principalId: string;
  readonly at: Date;
}

/** A person's joining the team an invitation is to (`DirectoryRepo.join`). */
export interface Joining {
  /** The organization the caller is in: their own, where they are alone. */
  readonly orgId: string;
  readonly principalId: string;
  /** The invitation secret's SHA-256, in hex. */
  readonly tokenHash: string;
  /** What they are called in the team. */
  readonly name: string;
  /** Whether another person of the team has the name the joiner gave. */
  readonly taken: (other: string) => boolean;
  /** Whether the inviter counts, asked under the move's locks (`Edition.holds`). */
  readonly holds?: (
    inviter: { orgId: string; principalId: string },
    using: unknown,
  ) => Promise<boolean>;
  /** Whether the team has a seat for one more person, given the people in it now; asked under the move's locks (`JoinTerms.seat`). */
  readonly seat?: (team: { orgId: string; people: number }, using: unknown) => Promise<boolean>;
  /** What the edition does of its own once the person is in, in the join's own transaction (`JoinTerms.joined`). */
  readonly joined?: (change: Left, using: unknown) => Promise<void>;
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
