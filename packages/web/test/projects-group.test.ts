// @vitest-environment jsdom
import type { ApiProject } from "@uketsugi/contracts";
import { screen, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { projects } from "./fixtures.ts";
import { answer, api, mockApi, open, violations } from "./support.ts";

const FERRY: ApiProject = {
  key: "me/ferry-notes",
  kind: "named",
  name: null,
  names: [],
  facts: 0,
  treatment: "private",
  chosen: true,
};

/** The section a person makes a named project in. */
async function naming() {
  return within(
    await screen.findByRole("region", { name: "A project for work that no repository names" }),
  );
}

describe("Projects of a group", () => {
  mockApi();

  it("makes a group's project with the group chosen and one line on the work, and shows whose it is", async () => {
    const sent: unknown[] = [];
    const made: ApiProject = {
      ...FERRY,
      key: "design-team/moodboard",
      name: "Moodboard",
      owned_by: "design-team",
      about: "References for the spring campaign",
    };
    const owners = [
      { group: "design-team", owner: "design-team" },
      { group: "ご家族", owner: null },
    ];
    api.use(
      answer("/api/projects", { ...projects, owners }),
      answer("/api/groups", {
        groups: [
          { name: "everyone", mine: true, members: [] },
          { name: "design-team", mine: true, members: [] },
          { name: "ご家族", mine: true, members: [] },
        ],
        people: [],
        administrator: false,
        you: "0197a000-0000-7000-8000-000000000001",
      }),
      http.post("*/api/projects", async ({ request }) => {
        sent.push(await request.json());
        api.use(
          answer("/api/projects", { ...projects, owners, projects: [...projects.projects, made] }),
        );
        return HttpResponse.json(made, { status: 201 });
      }),
    );
    const user = open("/projects");
    const section = await naming();
    const whose = await section.findByRole<HTMLSelectElement>("combobox", {
      name: "Whose project",
    });
    // `everyone` is the whole organization's and is not a group a project is made for.
    expect([...whose.options].map((option) => option.value)).toEqual(["", "design-team", "ご家族"]);
    expect(section.queryByRole("textbox", { name: /one line/ })).toBeNull();
    await user.selectOptions(whose, "design-team");
    await user.type(section.getByRole("textbox", { name: "Slug" }), "moodboard");
    // The key is said before the project is made.
    expect(section.getByText("design-team/moodboard", { selector: "code span" })).toBeTruthy();
    expect(section.queryByRole("textbox", { name: /short name for the group/ })).toBeNull();
    await user.type(section.getByRole("textbox", { name: "Display name (optional)" }), "Moodboard");
    await user.type(
      section.getByRole("textbox", { name: /What the work is, in one line/ }),
      "References for the spring campaign",
    );
    await user.click(section.getByRole("checkbox", { name: /Everybody in the group sees/ }));
    await user.type(section.getByRole("textbox", { name: "Slug" }), "{Enter}");
    expect(await section.findByText(/^design-team\/moodboard is made\./)).toBeTruthy();
    expect(sent).toEqual([
      {
        slug: "moodboard",
        name: "Moodboard",
        group: "design-team",
        shown_to_group: true,
        about: "References for the spring campaign",
      },
    ]);
    const table = within(screen.getByRole("table", { name: /Your projects/ }));
    expect(table.getByRole("row", { name: /Moodboard \(design-team\/moodboard\)/ })).toBeTruthy();
    expect(
      table.getByText("Belongs to design-team: References for the spring campaign"),
    ).toBeTruthy();
    // It is shared with its group alone, so one button, .
    expect(
      table.getByRole("button", { name: "Share with design-team design-team/moodboard…" }),
    ).toBeTruthy();
    expect(await violations()).toEqual([]);
  });

  it("asks for the group's short name when its name has none to make one from, and sends it", async () => {
    const sent: unknown[] = [];
    api.use(
      answer("/api/projects", { ...projects, owners: [{ group: "ご家族", owner: null }] }),
      answer("/api/groups", {
        groups: [{ name: "ご家族", mine: true, members: [] }],
        people: [],
        administrator: false,
        you: "0197a000-0000-7000-8000-000000000001",
      }),
      http.post("*/api/projects", async ({ request }) => {
        sent.push(await request.json());
        const made = { ...FERRY, key: "our-house/pantry", owned_by: "ご家族" };
        api.use(
          answer("/api/projects", {
            ...projects,
            projects: [...projects.projects, made],
            owners: [{ group: "ご家族", owner: "our-house" }],
          }),
        );
        return HttpResponse.json(made, { status: 201 });
      }),
    );
    const user = open("/projects");
    const section = await naming();
    await user.selectOptions(
      await section.findByRole("combobox", { name: "Whose project" }),
      "ご家族",
    );
    await user.type(section.getByRole("textbox", { name: "Slug" }), "pantry");
    expect(section.getByText("…/", { exact: true })).toBeTruthy();
    await user.type(
      section.getByRole("textbox", { name: /short name for the group/ }),
      "Our House",
    );
    // The slug's prefix is `ownerForm` of what was typed, not what was typed.
    expect(section.getByText("our-house/", { exact: true })).toBeTruthy();
    expect(section.queryByText("Our House/", { exact: false })).toBeNull();
    expect(section.getByText("our-house/pantry", { selector: "code span" })).toBeTruthy();
    await user.type(section.getByRole("textbox", { name: "Slug" }), "{Enter}");
    expect(await section.findByText(/^our-house\/pantry is made\./)).toBeTruthy();
    expect(sent).toEqual([
      { slug: "pantry", group: "ご家族", shown_to_group: false, owner: "Our House" },
    ]);
  });

  it("tells, before a join into a group's project, who will see what", async () => {
    const group: ApiProject = { ...FERRY, key: "design-team/moodboard", owned_by: "design-team" };
    api.use(answer("/api/projects", { ...projects, projects: [...projects.projects, group] }));
    const user = open("/projects");
    const table = within(await screen.findByRole("table", { name: /Your projects/ }));
    await user.click(
      table.getAllByRole("button", { name: /^Join .* into another project…/ })[0] as HTMLElement,
    );
    const dialog = within(
      await screen.findByRole("alertdialog", { name: "Join this project into another?" }),
    );
    expect(dialog.queryByText(/What comes in is yours alone at first/)).toBeNull();
    expect(dialog.getByText(/Use it when a repository was renamed/)).toBeTruthy();
    await user.type(dialog.getByRole("textbox", { name: "Join it into" }), "design-team/moodboard");
    expect(
      dialog.getByText(
        "What comes in is yours alone at first. When you share it, everybody in design-team can read it under your name. This cannot be undone.",
      ),
    ).toBeTruthy();
    expect(dialog.queryByText(/Use it when a repository was renamed/)).toBeNull();
    expect(dialog.queryByText(/again/)).toBeNull();
  });

  it("lists a group's project the person is out of, says so, and leaves them to delete what they wrote there, nothing else", async () => {
    const left: ApiProject = {
      ...FERRY,
      key: "household/flat",
      facts: 2,
      owned_by: undefined,
      left_group: "household",
    };
    api.use(answer("/api/projects", { ...projects, projects: [...projects.projects, left] }));
    open("/projects");
    const table = within(await screen.findByRole("table", { name: /Your projects/ }));
    expect(
      await table.findByText(/You are no longer in household\. What you wrote here is still yours/),
    ).toBeTruthy();
    expect(table.getByText("closed to you")).toBeTruthy();
    expect(table.getByRole("button", { name: /^Delete household\/flat/ })).toBeTruthy();
    expect(table.queryByRole("button", { name: /^Join household\/flat/ })).toBeNull();
    expect(
      table.queryByRole("button", { name: /household\/flat.*private|Share household\/flat/i }),
    ).toBeNull();
  });
});
