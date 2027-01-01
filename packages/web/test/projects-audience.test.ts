// @vitest-environment jsdom
import type { GroupList } from "@uketsugi/contracts";
import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PROJECT, projects } from "./fixtures.ts";
import { answer, api, mockApi, open } from "./support.ts";

const ANN = { id: "0197a000-0000-7000-8000-000000000001", name: "Ann" };
const RAVI = { id: "0197a000-0000-7000-8000-000000000003", name: "Ravi" };

/** A person whose only group is `Shop team`, which holds `members`. */
function inShop(members: GroupList["groups"][number]["members"], administrator: boolean) {
  const list: GroupList = {
    groups: [{ name: "Shop team", mine: true, members }],
    people: administrator ? [ANN, RAVI] : [],
    administrator,
    you: ANN.id,
  };
  api.use(answer("/api/groups", list));
}

/** The repository's row, shared with `Shop team`. */
function sharedWithShop() {
  const [repository, named] = projects.projects;
  if (repository === undefined || named === undefined) throw new Error("two projects");
  const shared = { ...repository, treatment: "shared", chosen: true, group: "Shop team" } as const;
  api.use(answer("/api/projects", { projects: [shared, named], sharing: true }));
}

describe("Projects, for a person whose one group is not everyone", () => {
  mockApi();

  it("offers that group by name, and says before sharing that nobody else is in it", async () => {
    inShop([ANN], true);
    const user = open("/projects");
    expect(screen.queryByRole("button", { name: `Share ${PROJECT}…` })).toBeNull();
    await user.click(
      await screen.findByRole("button", { name: `Share with Shop team ${PROJECT}…` }),
    );
    const dialog = within(await screen.findByRole("alertdialog", { name: "Share this project?" }));
    expect(
      dialog.getByText(/You are the only person in Shop team, so nobody else sees/),
    ).toBeTruthy();
  });

  it("says on the project's row, after it is shared, that nobody else is in the group", async () => {
    inShop([ANN], false);
    sharedWithShop();
    open("/projects");
    expect(await screen.findByText(/You are the only person in Shop team/)).toBeTruthy();
    expect(screen.getByText(/The administrator adds people to a group/)).toBeTruthy();
  });

  it("tells the administrator which person of the team is not in the group", async () => {
    inShop([ANN], true);
    sharedWithShop();
    open("/projects");
    expect(await screen.findByText(/You are the only person in Shop team/)).toBeTruthy();
  });

  it("names the people who joined and are not in the group, when somebody else is", async () => {
    inShop([ANN, { id: "0197a000-0000-7000-8000-000000000002", name: "Bo" }], true);
    sharedWithShop();
    open("/projects");
    expect(
      await screen.findByText(/Ravi is on your team but not in Shop team, and so does not see/),
    ).toBeTruthy();
  });
});

describe("Projects, for a folder two machines hold", () => {
  mockApi();

  it("says where the same folder is held under another machine, and how to put it right", async () => {
    const [, named] = projects.projects;
    if (named === undefined) throw new Error("a named project");
    const folder = (machine: string) => ({
      key: `file://${machine}/home/ann/shop`,
      kind: "path" as const,
      name: null,
      names: [],
      facts: 1,
      treatment: "private" as const,
      chosen: true,
    });
    api.use(
      answer("/api/projects", {
        projects: [folder("mini"), folder("laptop"), named],
        sharing: false,
      }),
    );
    open("/projects");
    expect(
      (await screen.findAllByText(/The same folder is also held under (laptop|mini)/)).length,
    ).toBe(2);
    expect(screen.getAllByText(/join one of them into the other/).length).toBe(2);
  });

  it("says on a shared project what sharing does not do", async () => {
    sharedWithShop();
    inShop([ANN, RAVI], true);
    open("/projects");
    expect(
      await screen.findByText(
        "What you told your agents stays yours until you show it, one fact at a time or several at once.",
      ),
    ).toBeTruthy();
  });
});
