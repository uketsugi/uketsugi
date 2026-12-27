/**
 * A folder with no origin is one project in every harness on a machine: Antigravity's sandbox
 * names the machine `sandbox`, and what either harness stored the other finds. Where two real
 * machines hold one path nothing is joined by guess.
 */
import { toolCaller } from "@uketsugi/testkit";
import { expect, test } from "vitest";
import { TESTIMONY } from "./sharing-world.ts";
import { CLIENT, describeUseCases } from "./use-case-world.ts";

describeUseCases("one folder, named by two harnesses", (w) => {
  let made = 0;
  const calls = (project: string) => toolCaller(w.app, w.owner, CLIENT, project);
  const claims = async (project: string) =>
    (await calls(project)("search_facts", { query: "queue retries" })).facts.map((f) => f.claim);
  const store = (project: string, claim: string) =>
    calls(project)("publish_fact", { claim, citations: TESTIMONY });
  const folder = () => `/home/ann/shop-${(made += 1)}`;

  test("what the sandbox stored, the machine's own harness finds", async () => {
    const path = folder();
    await store(`file://sandbox${path}`, "The queue retries six times");
    expect(await claims(`file://jason-mini${path}`)).toEqual(["The queue retries six times"]);
  });

  test("what the machine's own harness stored, the sandbox finds", async () => {
    const path = folder();
    await store(`file://jason-mini${path}`, "The queue retries four times");
    expect(await claims(`file://sandbox${path}`)).toEqual(["The queue retries four times"]);
  });

  test("what was stored under both names is joined, and nothing is lost", async () => {
    const path = folder();
    await store(`file://sandbox${path}`, "The queue retries three times");
    await store(`file://jason-mini${path}`, "The queue retries five times");
    // The second write found the first: both names are one project now.
    for (const machine of ["sandbox", "jason-mini"]) {
      expect(new Set(await claims(`file://${machine}${path}`))).toEqual(
        new Set(["The queue retries three times", "The queue retries five times"]),
      );
    }
  });

  test("two real machines at one path are not joined by guess", async () => {
    const path = folder();
    await store(`file://mini${path}`, "The queue retries two times");
    await store(`file://laptop${path}`, "The queue retries seven times");
    expect(await claims(`file://mini${path}`)).toEqual(["The queue retries two times"]);
    expect(await claims(`file://laptop${path}`)).toEqual(["The queue retries seven times"]);
    // The sandbox cannot tell which of them it is, so it holds its own.
    await store(`file://sandbox${path}`, "The queue retries nine times");
    expect(await claims(`file://sandbox${path}`)).toEqual(["The queue retries nine times"]);
  });
});
