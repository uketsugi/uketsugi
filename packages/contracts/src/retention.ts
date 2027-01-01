import { NOTE_WORDS, WAIT_WORDS } from "./closing-note.ts";

/**
 * What is kept of a person's data and for how long, in the words the dashboard's Your data page
 * shows. A test holds the page to these lines (`web/test/your-data.test.ts`), and the store's tests
 * hold each line to what the code does. The hosted edition's README repeats them, held by its test.
 */

/** A day in milliseconds: every window, age and expiry of a day is this. */
export const DAY_MS = 86_400_000;

/** An instant to the minute, in UTC: `2026-01-31T09:05Z`. Given as text, it is read as the ISO instant it already is. */
export function minute(at: Date | string): string {
  return `${(typeof at === "string" ? at : at.toISOString()).slice(0, 16)}Z`;
}

/** How long a record of what the model step cost is kept: the pruning in the store and the words below are both this. */
export const SPEND_KEPT_DAYS = 7;

/** Each kind of record, and how long it is kept. A deletion that takes a record takes it from the database itself. */
export const RETENTION = [
  {
    what: "Facts, tasks and the notes on them",
    kept: "Kept until you delete them, their project or your account. There is no timer.",
  },
  {
    what: "Earlier wordings of a fact, and redacted facts",
    kept: "An earlier wording stays with its fact until that is deleted. A redacted fact keeps no text.",
  },
  {
    what: "A session's note",
    kept: `${NOTE_WORDS} It also goes when you delete its project or your account.`,
  },
  {
    what: "What you and an agent said in a turn, kept for a language model to read, where your harness sends turns",
    kept: `Deleted once the model has read it, or when you remove the session's note. ${WAIT_WORDS}`,
  },
  {
    what: "The log of who did what",
    kept: "Holds ids, kinds and hashes and no text. The entries about a record are deleted with it.",
  },
  {
    what: "Tokens",
    kept: "Only a token's hash is kept, until the account is deleted.",
  },
  {
    what: "Confirmations, rulings and flags",
    kept: "Kept with the fact or task they are about, and deleted with it. Your confirmations of other people’s facts are deleted with your account.",
  },
  {
    what: "Your projects and how each is treated",
    kept: "Kept until you delete the project or your account.",
  },
  {
    what: "Groups and who is in them",
    kept: "Kept until you leave the group or delete your account. Who was added to a group, by whom and when, is kept with it.",
  },
  {
    what: "Invitation links",
    kept: "Only a link's hash is kept, with the id of the person who made it and when it was made and used. A link works once and for seven days; no timer deletes the record, and deleting the account of the person who made it leaves only an id that names nobody.",
  },
  {
    what: "Your account",
    kept: "Your name and the identifier you sign in with are kept until you delete the account. Then an id and a one-way hash of that identifier stay, so that the account cannot be opened again.",
  },
  {
    what: "Totals of language-model use",
    kept: "Counts of tokens, each with the id of the person whose session it was for and no text, kept for seven days. Deleting the account takes the id off them.",
  },
] as const;

/**
 * What a server where nobody can leave a group or delete their account says of the groups line:
 * what does end the keeping there. The hosted edition, where people can leave, says `RETENTION`'s.
 */
const GROUPS_WITHOUT_LEAVING =
  "Kept until a group's administrator takes you out of it, or whoever runs the server removes you. Who was added to a group, by whom and when, is kept with it.";

/** The lines of `RETENTION` as a server says them, by whether a person can leave a group there. */
export function retentionFor(canLeave: boolean): readonly { what: string; kept: string }[] {
  return canLeave
    ? RETENTION
    : RETENTION.map((row) =>
        row.what === "Groups and who is in them" ? { ...row, kept: GROUPS_WITHOUT_LEAVING } : row,
      );
}

/** What deleting an account leaves, and what a person is told before it is done. */
export const AFTER_DELETION = [
  "Deleting your account deletes every fact, task, note and session you wrote, in every project and in every group you shared it with, wherever it now is, a group you have since left included: the people in those groups stop reading it. Facts of other people that cited yours are marked as having a source that changed.",
  "What stays is what other people wrote, and what you did to their records, which the log keeps as ids and codes with no text, under an account that has no name.",
  "Of the account itself two things stay, and no text: its internal id, on the account's own row and private audience and wherever you are named on what is not yours, on the log, flags, invitations and a task's lease; and a one-way hash of the identifier your sign-in provider gave you, kept so that the account cannot be opened again, which anyone who holds that identifier could match.",
] as const;

/** What the open edition says of backups. */
export const LOCAL_BACKUPS =
  "A backup is a file you make with `ukt backup` and keep on your own disk. Deleting a project or a fact does not reach it, and restoring one brings back what it held.";

/**
 * What each table of the store is kept under, by the `what` of the line of `RETENTION` that says
 * how long it is kept: a test holds this list to the tables the store makes, so that a table added
 * later holding something of a person is a line that is said and not a record left unmentioned.
 */
export const KEPT_UNDER = {
  facts: "Facts, tasks and the notes on them",
  tasks: "Facts, tasks and the notes on them",
  task_notes: "Facts, tasks and the notes on them",
  fact_idents: "Facts, tasks and the notes on them",
  cited_facts: "Facts, tasks and the notes on them",
  outbox: "Facts, tasks and the notes on them",
  events: "The log of who did what",
  rulings: "Confirmations, rulings and flags",
  flags: "Confirmations, rulings and flags",
  confirmations: "Confirmations, rulings and flags",
  sessions: "A session's note",
  session_turns:
    "What you and an agent said in a turn, kept for a language model to read, where your harness sends turns",
  projects: "Your projects and how each is treated",
  project_names: "Your projects and how each is treated",
  project_choices: "Your projects and how each is treated",
  audiences: "Groups and who is in them",
  audience_head: "Groups and who is in them",
  audience_members: "Groups and who is in them",
  invitations: "Invitation links",
  principals: "Your account",
  credentials: "Tokens",
  model_spend: "Totals of language-model use",
} as const;
