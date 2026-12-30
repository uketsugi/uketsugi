/** What `ukt upgrade --settle` says once the service answers: of an update, or of the same release put in place again. */
import { POSTGRES_AFTER_UPGRADE } from "./host-store.ts";

/** What is said of a release put in place again: that it was, whether the service answers on it, and where `ukt rollback` goes. */
export function putAgain(to: string, from: string, service: string, answers: boolean): string {
  const served = answers
    ? `Your service (${service}) was restarted and answers on it.`
    : `\`ukt rollback\` returns to ${from}.`;
  return `uketsugi ${to} was put in place again. ${served}`;
}

/** Where `ukt rollback` goes after an update that has no migration of its own to tell. */
function rollsTo(from: string, snapshot: string | null): string {
  return snapshot === null
    ? `The store was not changed. \`ukt rollback\` brings back ${from}.`
    : `\`ukt rollback\` returns to ${from} and to the copy of the store from before that update, ${snapshot}; what is stored from now on would be lost by it.`;
}

/** What an update's migration did, and where `ukt rollback` goes. */
function migrationLines(from: string, snapshot: string | null): string[] {
  return snapshot === null
    ? [`The store needed no migration. \`ukt rollback\` brings back ${from}.`]
    : [
        `The store was migrated, and the copy of it from before is ${snapshot}.`,
        `\`ukt rollback\` returns to ${from} and to that copy; what is stored from now on would be lost by it.`,
      ];
}

/** What is said once the service answers on the new release: of an update, or of the same release put in place again. */
export function answeredLines(said: {
  again: boolean;
  migrated: boolean;
  postgres: boolean;
  from: string;
  to: string;
  service: string;
  snapshot: string | null;
}): string[] {
  const { again, migrated, postgres, from, to, service, snapshot } = said;
  const head =
    again && !migrated
      ? putAgain(to, from, service, true)
      : `uketsugi ${from} is now ${to}. Your service (${service}) was restarted and answers on it.`;
  const tail = again && !migrated ? [rollsTo(from, snapshot)] : migrationLines(from, snapshot);
  // A PostgreSQL database is migrated with no copy, so no copy found is no proof that nothing was migrated.
  return [head, ...(postgres ? [POSTGRES_AFTER_UPGRADE] : tail)];
}
