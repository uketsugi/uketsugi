import { ownerForm } from "@uketsugi/contracts";

/**
 * The owner part of a group's projects (`<owner>/<slug>`), made from the name the person gave or
 * the group's when its first project is made, and never again: `ownerForm` of it and, where another
 * group's projects have it already, or it is `me`, the first of `-2`, `-3`... that none has. Null
 * when nothing is there to make one from: the person gives a short name then. Two groups never
 * share one, so a group's name may be anything and two names may come to the same form.
 */
export function groupOwnerKey(name: string, taken: ReadonlySet<string>): string | null {
  const base = ownerForm(name);
  if (base === null) return null;
  const used = new Set([...taken, "me"]);
  let key = base;
  for (let n = 2; used.has(key); n += 1) key = `${base}-${n}`;
  return key;
}
