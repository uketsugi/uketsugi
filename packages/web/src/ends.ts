import { differenceInCalendarDays, differenceInDays, differenceInMinutes, format } from "date-fns";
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

/**
 * When a limit frees, in the reader's own time as one says it: `today at 4:00 PM (in 3 hours)`,
 * `tomorrow at 4:00 PM (in about 20 hours)`.
 */
export function freesWords(at: string, now: Date = new Date()): string {
  const when = new Date(at);
  const days = differenceInCalendarDays(when, now);
  const day = days <= 0 ? "today" : days === 1 ? "tomorrow" : format(when, "EEEE d MMMM");
  const minutes = Math.max(0, differenceInMinutes(when, now));
  const hours = Math.round(minutes / 60);
  const left =
    minutes < 60
      ? "in less than an hour"
      : `in ${hours === 1 ? "an hour" : `${String(hours)} hours`}`;
  return `${day} at ${format(when, "h:mm a")} (${left})`;
}
