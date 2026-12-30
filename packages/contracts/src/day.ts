/**
 * A calendar day as the service writes it, in a message, a mail or a page: `March 16, 2026`. In
 * the reader's own zone where `zone` (an IANA name) is left out; the server passes `"UTC"`, since
 * it does not know the reader's.
 */
export function dayWords(at: Date | string, zone?: string): string {
  const options = { day: "numeric", month: "long", year: "numeric", timeZone: zone } as const;
  return new Intl.DateTimeFormat("en-US", options).format(new Date(at));
}
