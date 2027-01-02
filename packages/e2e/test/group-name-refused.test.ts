/**
 * An agent that names a project of a group's form (`<owner>/<slug>`) that its person cannot use is
 * told what is the case, for every verb, and in the same words whether or not such a project and
 * group exist: a group's name is not something somebody outside it may learn from a refusal.
 */
import { createApp, createTokenIdentity, listFacts } from "@uketsugi/core";
import { TOOL_NAMES } from "@uketsugi/contracts";
import { expect, test } from "vitest";
import { groupsWorld } from "./groups-world.ts";
import { CLIENT, describeUseCases } from "./use-case-world.ts";

const ARGS: Record<(typeof TOOL_NAMES)[number], Record<string, unknown>> = {
  search_facts: { query: "the bins" },
  publish_fact: { claim: "The bins go out on Thursday", citations: "the person said so" },
  update_fact: { id: "00000000-0000-4000-8000-000000000000", claim: "x" },
  search_tasks: {},
  publish_task: { title: "Put the bins out" },
  claim_task: { id: "00000000-0000-4000-8000-000000000000" },
  update_task: { id: "00000000-0000-4000-8000-000000000000", note: "x" },
};

describeUseCases("a group's project that a person cannot use", (w) => {
  const s = groupsWorld(w);
  const app = () => createApp({ ...s.ports, identity: createTokenIdentity(s.ports) });

  /** What Cy, who is in no group, is told by each tool naming `key`, with the name as `<name>`. */
  async function toldBy(key: string) {
    const told: Record<string, string> = {};
    for (const tool of TOOL_NAMES) {
      const result = await app().callTool(s.cy, tool, { project: key, ...ARGS[tool] }, CLIENT);
      // The whole answer, as a transport carries it: its text, its error's code and its structure.
      told[tool] = JSON.stringify(result).split(key).join("<name>");
    }
    return told;
  }

  test("every verb is told that the name is none of its person's, what a group is and what to do", async () => {
    const { key } = await s.flat("Flat plainly", "bins");

    const told = await toldBy(key);

    for (const text of Object.values(told)) {
      expect(text).toContain("<name> is none of your projects.");
      expect(text).toContain("belongs to a group");
      expect(text).toContain("ask whoever runs the group");
      expect(text).toContain("this folder's own project, which needs no asking");
      // An agent in a repository with an origin is sent to the origin, and one with none to the folder: the block's own words.
      expect(text).toContain("this repository's origin remote as host/owner/name");
      expect(text).toContain("where there is no origin, file:// followed by this machine's name");
      expect(text).not.toContain("project is required");
      expect(text).not.toContain("ukt doctor");
    }
  });

  test("the words are the same whether the project and its group exist or not", async () => {
    const { key } = await s.flat("Flat alike", "bins");

    expect(await toldBy(key)).toEqual(await toldBy("nobody-made-this/bins"));
    // The dashboard's list, filtered to such a name, answers the same too.
    const asked = async (project: string) =>
      JSON.stringify(await listFacts(s.ports, s.cy, { project, limit: 25 }));
    expect((await asked(key)).split(key).join("<name>")).toBe(
      (await asked("nobody-made-this/bins")).split("nobody-made-this/bins").join("<name>"),
    );
  });

  test("a name of the person's own form and a malformed one keep the older words", async () => {
    await expect(s.calls(s.cy, "me/never-made")("search_facts", { query: "x" })).rejects.toThrow(
      "project is required",
    );
  });
});
