/**
 * A folder with no origin is one project in every harness on a machine: Antigravity's sandbox
 * names the machine `sandbox`, and what either harness stored the other finds. A name that is
 * plainly none (`sandbox`, `unknown`, nothing) is that machine's; a name nobody wrote under is
 * answered from the one project at the path, when a search asks. Where two real machines hold one
 * path nothing is joined by guess.
 */
import { NOTHING_FOUND } from "@uketsugi/contracts";
import { toolCaller } from "@uketsugi/testkit";
import { expect, test } from "vitest";
import { sharedWorld, TESTIMONY } from "./sharing-world.ts";
import { CLIENT, describeUseCases } from "./use-case-world.ts";

describeUseCases("one folder, named by two harnesses", (w) => {
  const shared = sharedWorld(w);
  let made = 0;
  const calls = (project: string) => toolCaller(w.app, w.owner, CLIENT, project);
  /** The claims kept in the project itself: a search from a folder also shows labelled facts of the person's other folders. */
  const claims = async (project: string) =>
    (await calls(project)("search_facts", { query: "queue retries" })).facts
      .filter((f) => f.project === undefined)
      .map((f) => f.claim);
  const store = (project: string, claim: string) =>
    calls(project)("publish_fact", { claim, citations: TESTIMONY });
  const folder = () => `/home/ann/shop-${(made += 1)}`;
  /** A folder named for the repository `api`, one of several of that name. */
  const apiFolder = () => `/home/ann/${(made += 1)}/api`;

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

  test.each(["localhost", "HOST", "HOSTNAME"])(
    "a folder named by the stand-in %s is the machine's folder at that path, whichever is written first",
    async (standIn) => {
      const path = folder();
      await store(`file://jason-mini${path}`, "The queue retries twenty-two times");
      await store(`file://${standIn}${path}`, "The queue retries twenty-three times");
      const both = new Set([
        "The queue retries twenty-two times",
        "The queue retries twenty-three times",
      ]);
      for (const name of [
        `file://jason-mini${path}`,
        `file://${standIn}${path}`,
        `file://${path}`,
      ]) {
        expect(new Set(await claims(name)), name).toEqual(both);
      }
    },
  );

  test("a machine really called host loses nothing: alone at its path its facts stay under its name, and with another machine they are joined, not dropped", async () => {
    const path = folder();
    await store(`file://host${path}`, "The queue retries twenty-four times");
    expect(await claims(`file://host${path}`)).toEqual(["The queue retries twenty-four times"]);
    await store(`file://jason-mini${path}`, "The queue retries twenty-five times");
    const both = new Set([
      "The queue retries twenty-four times",
      "The queue retries twenty-five times",
    ]);
    expect(new Set(await claims(`file://jason-mini${path}`))).toEqual(both);
    expect(new Set(await claims(`file://host${path}`))).toEqual(both);
  });

  test("a search under a name nobody wrote under finds the person's facts of that folder, labelled with the name they are kept under; claims and writes under that name then meet", async () => {
    const path = folder();
    const real = `file://jason-mini${path}`;
    await store(real, "The queue retries eight times");
    await calls(real)("publish_task", { title: "Raise the queue retries", description: "to nine" });
    const guess = `file://lena-host${path}`;
    const found = await calls(guess)("search_facts", { query: "queue retries" });
    expect(found.project).toBe(guess);
    expect(found.facts.map((f) => [f.claim, f.project])).toContainEqual([
      "The queue retries eight times",
      real,
    ]);
    // The agent says the right name from then on: search, claim and update meet.
    const [task] = (await calls(real)("search_tasks", { query: "queue retries" })).tasks;
    expect(task).toBeDefined();
    await calls(real)("claim_task", { id: task?.id ?? "" });
    // A refused call under the guess left no project behind to hide the facts from later guesses.
    await calls(guess)("claim_task", { id: task?.id ?? "" }).catch(() => undefined);
    expect(await claims(real)).toEqual(["The queue retries eight times"]);
  });

  test("a note written under a name that could be a machine's is that machine's own, and what is searched there is not lost", async () => {
    const path = folder();
    await store(`file://jason-mini${path}`, "The queue retries ten times");
    await store(`file://lena-host${path}`, "The queue retries eleven times");
    expect(await claims(`file://jason-mini${path}`)).toEqual(["The queue retries ten times"]);
    expect(await claims(`file://lena-host${path}`)).toEqual(["The queue retries eleven times"]);
  });

  test("what is written under a name that is plainly none goes to the one machine's project", async () => {
    const path = folder();
    await store(`file://jason-mini${path}`, "The queue retries twelve times");
    await store(`file://UNKNOWN${path}`, "The queue retries thirteen times");
    expect(new Set(await claims(`file://jason-mini${path}`))).toEqual(
      new Set(["The queue retries twelve times", "The queue retries thirteen times"]),
    );
  });

  test("with two machines at the path a guess holds nothing of its own, and another person's projects are never looked at", async () => {
    const path = folder();
    await store(`file://mini${path}`, "The queue retries fifteen times");
    await store(`file://laptop${path}`, "The queue retries sixteen times");
    expect(await claims(`file://lena-host${path}`)).toEqual([]);
  });

  test.each(["lena-host", "localhost", "HOST", "HOSTNAME"])(
    "a guess, a stand-in among them (%s), finds nothing of another person's, whoever else holds the path",
    async (name) => {
      const path = folder();
      await store(`file://jason-mini${path}`, "The queue retries seventeen times");
      const found = await shared.calls(shared.bob, `file://${name}${path}`)("search_facts", {
        query: "queue retries",
      });
      expect(found.facts).toEqual([]);
      expect(found.project).toBe(`file://${name.toLowerCase()}${path}`);
    },
  );

  test("a folder given an origin does not look empty: the search under the origin names the caller's folders that hold facts, the latest first, in `message`, and joins nothing", async () => {
    const [old, newer, other] = [apiFolder(), apiFolder(), apiFolder()];
    const unrelatedFolder = folder();
    await store(`file://mini${unrelatedFolder}`, "The queue retries seventeen times");
    await store(`file://mini${old}`, "The queue retries eighteen times");
    w.clock.advance(1000);
    await store(`file://mini${newer}`, "The queue retries nineteen times");
    w.clock.advance(1000);
    await store(`file://mini${other}`, "The queue retries twenty times");
    const origin = "github.com/acme/api";
    const found = await calls(origin)("search_facts", { query: "queue retries" });
    expect(found.facts).toEqual([]);
    // Not "nothing found": the matching folders, with how many, the latest first.
    const message = found.message ?? "";
    expect(message).not.toContain("nothing found");
    expect(message).toContain(`1 under file://mini${other}, 1 under file://mini${newer}`);
    // A folder that cannot be this one, by its name, is not named, though its facts match.
    expect(message).not.toContain(unrelatedFolder);
    const said = await w.app.callTool(
      w.owner,
      "search_facts",
      { project: origin, query: "queue retries" },
      CLIENT,
    );
    expect(said.content[0]?.text).toContain("search again with that name as `project`");
    // Nothing was joined: the folder still holds its fact, and the origin holds none.
    expect(await claims(`file://mini${old}`)).toEqual(["The queue retries eighteen times"]);
    // Another person's folders are not named, and a project that holds something names none.
    const bob = await shared.calls(shared.bob, origin)("search_facts", { query: "queue retries" });
    expect(bob.message).toBe(NOTHING_FOUND);
    // Folders whose facts do not match the question are not named: the measured line alone.
    const unrelated = await calls(origin)("search_facts", { query: "zebra xylophone quartz" });
    expect(unrelated.message).toBe(NOTHING_FOUND);
    // Where only unrelated folders match, the reply is the measured line alone.
    const stranger = await calls("github.com/acme/billing")("search_facts", {
      query: "queue retries",
    });
    expect(stranger.message).toBe(NOTHING_FOUND);
    await store(origin, "The queue retries twenty-one times");
    const held = await calls(origin)("search_facts", { query: "queue retries" });
    expect(held.message ?? "").not.toContain("others of yours");
  });
});
