/** The export holds a fact that was edited while it was being read, on whichever page it was. */
import { exportMarkdown } from "@uketsugi/core";
import { expect, test } from "vitest";
import { describeUseCases } from "./use-case-world.ts";

describeUseCases("an export while a fact is edited", (w) => {
  test("a fact on page two that is edited while page one is read is in the export once", async () => {
    const made: string[] = [];
    for (let n = 0; n < 205; n++) {
      w.clock.advance(1_000);
      made.push((await w.publish(`Export fact number ${n} is stored`, `src/export-${n}.ts:1`)).id);
    }
    const oldest = made[0] ?? "";
    let reads = 0;
    const read = w.store.facts.list.bind(w.store.facts);
    const facts = Object.create(w.store.facts) as typeof w.store.facts;
    facts.list = async (scope, query) => {
      const page = await read(scope, query);
      reads += 1;
      if (reads === 1) {
        w.clock.advance(1_000);
        await w.plain("update_fact", { id: oldest, detail: "Edited while the export ran." });
      }
      return page;
    };
    const ports = {
      ...w.portsWith(null),
      store: Object.assign(Object.create(w.store) as typeof w.store, { facts }),
    };
    const [file] = await exportMarkdown(ports, w.owner);
    const text = file?.content ?? "";
    expect(text.split(`- Id: ${oldest}`)).toHaveLength(2);
    expect(text).toContain("Export fact number 0 is stored");
    expect((text.match(/^## /gm) ?? []).length).toBe(205);
  }, 60_000);
});
