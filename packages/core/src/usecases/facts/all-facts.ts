/** Every fact of a scope that a listing matches, read a page at a time: what an export and a person's own data are made of. */
import type { ApiFact } from "@uketsugi/contracts";
import type { Caller, Fact, ReadScope } from "../../domain.ts";
import { apiFacts } from "../../facts/views.ts";
import type { CorePorts } from "../../ports.ts";
import type { FactListQuery } from "../../store-port.ts";

const PAGE = 200;

type Position = Pick<Fact, "updatedAt" | "id">;

function newerThan(fact: Position, than: Position): boolean {
  return (
    fact.updatedAt.getTime() > than.updatedAt.getTime() ||
    (fact.updatedAt.getTime() === than.updatedAt.getTime() && fact.id > than.id)
  );
}

/**
 * Every fact of a scope that a listing matches, newest first, read a page at a time. A page is
 * read from where the last one ended, so a fact edited meanwhile jumps to the front and would be
 * missed: after the last page the front is read again, down to what was there at the start, until
 * nothing is newer than that, and each fact is kept once, as its last reading had it.
 */
export async function allFacts(
  ports: Pick<CorePorts, "store">,
  scope: ReadScope,
  query: Pick<FactListQuery, "project" | "author">,
): Promise<Fact[]> {
  const found = new Map<string, Fact>();
  /** Reads pages from the front, or after `from`, until a page falls short or `stop` says so. */
  const read = async (from: Position | undefined, stop: (fact: Fact) => boolean) => {
    let before = from;
    for (;;) {
      const page = await ports.store.facts.list(scope, { ...query, before, limit: PAGE });
      const held = page.findIndex(stop);
      for (const fact of held < 0 ? page : page.slice(0, held)) found.set(fact.id, fact);
      const last = page.at(-1);
      if (held >= 0 || last === undefined || page.length < PAGE) return;
      before = last;
    }
  };
  const newest = () =>
    [...found.values()].reduce<Fact | undefined>(
      (best, fact) => (best === undefined || newerThan(fact, best) ? fact : best),
      undefined,
    );
  await read(undefined, () => false);
  for (let top = newest(); top !== undefined;) {
    const was = top;
    await read(undefined, (fact) => !newerThan(fact, was));
    const now = newest();
    if (now === undefined || !newerThan(now, was)) break;
    top = now;
  }
  return [...found.values()].sort((a, b) => (newerThan(a, b) ? -1 : 1));
}

/** Facts as an export has them: each with its text, as the caller reads it; a redacted fact has none and is left out. */
export function exportable(
  ports: Pick<CorePorts, "store">,
  caller: Caller,
  stored: readonly Fact[],
): Promise<ApiFact[]> {
  return apiFacts(
    ports,
    caller,
    stored.filter((fact) => fact.claim !== null),
  );
}
