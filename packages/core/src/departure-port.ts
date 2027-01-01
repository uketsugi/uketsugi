/**
 * What a person takes with them when something of theirs ends: the counts a deletion of a project,
 * of what they wrote in a group or a team they are out of, or of an account reports, what an
 * account holds, and the records of a departure. Plain values, which the store port and the repositories import.
 */

/** What deleting a project took from a person. */
export interface ForgottenProject {
  readonly facts: number;
  readonly tasks: number;
  readonly sessions: number;
}

/** Everything one person wrote that a scope holds, in every project, and where in the scope it is. */
export interface AccountHoldings {
  readonly facts: number;
  readonly tasks: number;
  readonly sessions: number;
  /** Notes they wrote on tasks, theirs or other people's. */
  readonly taskNotes: number;
  /** Facts they confirmed. */
  readonly confirmations: number;
  /** What of the facts and tasks each audience of the scope holds, by audience id. */
  readonly byAudience: ReadonlyMap<string, { readonly facts: number; readonly tasks: number }>;
}

/** What an account's deletion took. */
export interface ErasedAccount {
  readonly credentials: number;
  readonly facts: number;
  readonly tasks: number;
  readonly sessions: number;
}

/** A person's departure from the organization they are live in (`DirectoryRepo.leave`). */
export interface Leaving {
  readonly orgId: string;
  readonly principalId: string;
  /** The organization their own rows move to, made here. */
  readonly newOrgId: string;
  readonly at: Date;
  /** Ids for what the departure itself writes: the flags on facts whose source moved or stayed. */
  readonly id: () => string;
}

/** How many facts and tasks a deletion of what a person wrote took. */
export interface ForgottenWritten {
  readonly facts: number;
  readonly tasks: number;
}

/** One fact or task, named to be the only record a deletion is about. */
export interface OnlyRecord {
  readonly kind: "fact" | "task";
  readonly id: string;
}

/** An organization a person has left, and when. */
export interface LeftTeam {
  readonly orgId: string;
  readonly leftAt: Date;
}

/** What a person holds in a project, and what of other people's they see there. */
export interface ProjectHoldings extends ForgottenProject {
  readonly othersFacts: number;
  readonly othersTasks: number;
}
