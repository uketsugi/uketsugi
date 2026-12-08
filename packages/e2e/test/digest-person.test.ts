/**
 * A person's decision in a session's record: the model step keeps it and cites the person's
 * words, and only words the person wrote.
 */
import { expect, test } from "vitest";
import { candidate, FOUND, scripted, serverWith } from "./digest-world.ts";
import { describeUseCases } from "./use-case-world.ts";

const RULE = "from now on always use UTC in job logs";

describeUseCases("what the model step writes of a person's decision", (w) => {
  test("a decision is cited to the person's words, with no file; words or a person the model made up leave it out", async () => {
    const runner = scripted({
      extract: () => ({
        facts: [
          candidate("Job logs always use UTC timestamps", [], "", "", RULE),
          candidate("Job logs never carry a zone", [], "", "", "never write a zone in a log"),
          candidate("Nobody deploys on Fridays", [
            '[{"kind":"person","who":"Priya, on call","quote":"never deploy on Fridays"}]',
          ]),
        ],
      }),
    });
    const server = serverWith(w, runner);
    await server.call("search_facts", { query: "how are job logs written" });
    const { orgId, id } = await server.session();
    await w.store.sessions.addTurn(orgId, id, {
      id: w.ids.uuid(),
      request: `Why is the refresh slow? Also, ${RULE}.`,
      answer: FOUND,
      at: w.clock.now(),
    });
    await server.end("Noted.");
    await server.drain();

    expect(server.reports[0]).toMatchObject({ written: 1, refused: { uncited: 2 } });
    const [fact] = await w.store.facts.list(w.scope, { project: server.project, limit: 10 });
    expect(fact?.claim).toBe("Job logs always use UTC timestamps");
    expect((await w.factOf(fact?.id ?? "")).citations).toEqual([
      {
        citation: { kind: "person", who: "you", quote: RULE },
        class: "testimony",
        reason: "a person said so",
      },
    ]);
  });
});
