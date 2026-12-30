/** The words the dashboard says to a person of getting in and of the token: the open edition's are the contract's, and an edition may give its own. */
import { OPEN_DASHBOARD_WORDS, type DashboardWords } from "@uketsugi/contracts";

export { OPEN_DASHBOARD_WORDS, type DashboardWords };

/** The words an edition gives, or the open edition's where it gives none. */
export function wordsOf(edition: { readonly dashboard?: DashboardWords }): DashboardWords {
  return edition.dashboard ?? OPEN_DASHBOARD_WORDS;
}
