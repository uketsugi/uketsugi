import { differenceInDays, format } from "date-fns";
import { count } from "./ui.tsx";

/**
 * When something ends, as people write a date and time, with how long is left: `2 January 2027,
 * 14:30 (6 days left)`. Whole days are counted down, so a link never promises more than it has.
 */
export function endsWords(at: string, now: Date = new Date()): string {
  const date = new Date(at);
  const days = differenceInDays(date, now);
  const left =
    date <= now ? "ended" : days === 0 ? "less than a day left" : `${count(days, "day")} left`;
  return `${format(date, "d MMMM yyyy, HH:mm")} (${left})`;
}

/** The calendar day, as a person reads it. */
export const dayOf = (at: string) =>
  new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
