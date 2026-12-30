import { differenceInCalendarDays, differenceInDays, differenceInMinutes } from "date-fns";
import { dayAndTimeOf, timeOf, weekdayOf } from "./time.ts";
import { count } from "./ui.tsx";

/**
 * When something ends, as people write a date and time, with how long is left: `January 2, 2027,
 * 14:30 (6 days left)`. Whole days are counted down, so a link never promises more than it has.
 */
export function endsWords(at: string, now: Date = new Date()): string {
  const date = new Date(at);
  const days = differenceInDays(date, now);
  const left =
    date <= now ? "ended" : days === 0 ? "less than a day left" : `${count(days, "day")} left`;
  return `${dayAndTimeOf(at)} (${left})`;
}

/**
 * When a limit frees, in the reader's own time as one says it: `today at 16:00 (in 3 hours)`,
 * `tomorrow at 16:00 (in about 20 hours)`.
 */
export function freesWords(at: string, now: Date = new Date()): string {
  const when = new Date(at);
  const days = differenceInCalendarDays(when, now);
  const day = days <= 0 ? "today" : days === 1 ? "tomorrow" : weekdayOf(at);
  const minutes = Math.max(0, differenceInMinutes(when, now));
  const hours = Math.round(minutes / 60);
  const left =
    minutes < 60
      ? "in less than an hour"
      : `in ${hours === 1 ? "an hour" : `${String(hours)} hours`}`;
  return `${day} at ${timeOf(at)} (${left})`;
}
