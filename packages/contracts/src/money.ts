/** US cents as dollars, without cents where there are none: $12, $7.20. The one way a price is written, in the page, the notices and the site. */
export function dollars(cents: number): string {
  const text = (cents / 100).toFixed(2);
  return `$${text.endsWith(".00") ? text.slice(0, -3) : text}`;
}
