/**
 * Every day and time the page writes, in one place and one form: English words as the service's own messages and mails write them
 * (`March 16, 2026`), 24 hours, in the reader's own zone. A date the payment provider keeps is in UTC. `zone` is an
 * IANA name for a test or for that provider's date; the page passes none.
 */
import { dayWords } from "@uketsugi/contracts";

const written = (options: Intl.DateTimeFormatOptions, at: string, zone?: string): string =>
  new Intl.DateTimeFormat("en-US", { ...options, timeZone: zone, hourCycle: "h23" }).format(
    new Date(at),
  );

/** The calendar day: `January 2, 2027`. */
export const dayOf = (at: string, zone?: string): string => dayWords(at, zone);

/** The time of day: `14:30`. */
export const timeOf = (at: string, zone?: string): string =>
  written({ hour: "2-digit", minute: "2-digit" }, at, zone);

/** A day and a time: `January 2, 2027, 14:30`. */
export const dayAndTimeOf = (at: string, zone?: string): string =>
  `${dayOf(at, zone)}, ${timeOf(at, zone)}`;

/** The day with its weekday, for a day within the week or two: `Tuesday, March 16`. */
export function weekdayOf(at: string, zone?: string): string {
  const options = { weekday: "long", month: "long", day: "numeric" } as const;
  return written(options, at, zone);
}

/** The day the payment provider keeps a plan to, which it counts in UTC. */
export const providerDayOf = (at: string): string => dayOf(at, "UTC");
