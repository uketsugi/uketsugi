/**
 * The width of the vector column of facts is the width of the vectors the model makes: a model of
 * another width fails at the cast in the statement that publishes the fact, so the two are held
 * together here and not by anyone remembering.
 */
import { CATALOG } from "@uketsugi/embed";
import { beforeAll, expect, test } from "vitest";
import { onEachHost, type Host } from "./support/leave-world.ts";

onEachHost("the vector column", (open) => {
  let host: Host;
  beforeAll(() => {
    host = open();
  });

  test("is as wide as the embedding model's vectors", async () => {
    const [column] = await host.rows(
      `select atttypmod::int as width from pg_attribute where attrelid = 'facts'::regclass and attname = 'vector'`,
    );
    expect(column?.width).toBe(CATALOG.dims);
  });
});
