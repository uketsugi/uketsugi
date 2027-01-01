/**
 * A fact that rests on a document that needs sign-in, or on a file only its person has, is shown
 * to the group by its person as their own words are, and by nothing else.
 */
import { factDetail, showFact } from "@uketsugi/core";
import { expect, test } from "vitest";
import { sharedWorld } from "./sharing-world.ts";
import { describeUseCases } from "./use-case-world.ts";

const ON_MY_DISK = { kind: "file", path: "/home/ann/leases/flat.pdf", lines: "3" };
const BEHIND_SIGN_IN = { kind: "document", title: "The lease portal" };

describeUseCases(
  "what rests on a file or a document only its person can open is theirs to show",
  (w) => {
    const s = sharedWorld(w);
    let made = 0;

    test.each([
      ["a document that needs sign-in", BEHIND_SIGN_IN],
      ["a file only the person has", ON_MY_DISK],
    ])(
      "%s: held back, offered to its person, read by the group once shown",
      async (_, citation) => {
        const project = `github.com/acme/own-files-${(made += 1)}`;
        await s.choose(s.ann, project, "shared");
        await s.choose(s.bob, project, "shared");
        const fact = await s.calls(s.ann, project)("publish_fact", {
          claim: "The lease runs to the end of June",
          citations: [citation],
        });
        const bob = async () =>
          (await s.calls(s.bob, project)("search_facts", { id: fact.id })).facts.find(
            (one) => one.id === fact.id,
          );
        expect(await bob()).toBeUndefined();
        expect(fact.private_because).toContain(
          "because it rests on a file or a document that only they can open. They can show it",
        );

        const { showing } = await factDetail(s.ports, s.ann, fact.id);
        expect(showing).toMatchObject({ state: "offer", kind: "fact" });
        await showFact(s.ports, s.ann, fact.id, { token: showing?.token ?? "" });
        expect(await bob()).toMatchObject({ claim: "The lease runs to the end of June" });
      },
    );
  },
);
