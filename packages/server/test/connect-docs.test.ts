/** The connect lines a person types are written by hand in the README and `docs/agents.md`; each of the server's own rows must be there as it is built. */
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { connectInfo } from "../src/connect.ts";

const read = (path: string) =>
  readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8").split("\n");

test("every harness's command to add the server is a line of the README or of docs/agents.md", () => {
  const written = new Set(
    [...read("README.md"), ...read("docs/agents.md")].map((line) => line.trim()),
  );
  const { harnesses } = connectInfo("http://127.0.0.1:7410", null, false);
  const missing = harnesses
    .filter((harness) => harness.add_kind === "command")
    .flatMap((harness) => harness.add.split("\n"))
    .filter((line) => !written.has(line));
  expect(missing).toEqual([]);
});
