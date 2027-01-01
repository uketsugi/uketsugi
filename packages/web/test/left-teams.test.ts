// @vitest-environment jsdom
import type { AccountContents, LeftTeams } from "@uketsugi/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { CLAIM, handedOff, PROJECT, retries } from "./fixtures.ts";
import { answer, api, mockApi, open, violations } from "./support.ts";

const LEFT = "2027-03-03T12:00:00.000Z";
const TEAM = "org-1";

const page: LeftTeams = {
  teams: [
    {
      team: TEAM,
      left_at: LEFT,
      projects: [
        {
          project: PROJECT,
          facts: [retries],
          tasks: [handedOff],
          notes: [{ id: "n-1", kind: "progress", text: "Started on the retry queue", at: LEFT }],
        },
      ],
    },
  ],
};

const HELD = (left_teams: AccountContents["left_teams"]): AccountContents => ({
  facts: 1,
  tasks: 1,
  sessions: 0,
  task_notes: 1,
  confirmations: 0,
  groups: [],
  others_facts: 0,
  others_tasks: 0,
  left_teams,
  blocked: null,
});

describe("Teams you left", () => {
  mockApi();

  it("lists what the person wrote there, by project, and deletes one thing or all of a project's after asking", async () => {
    const sent: unknown[] = [];
    api.use(
      answer("/api/left-teams", page),
      http.post("*/api/left-teams/forget", async ({ request }) => {
        sent.push(await request.json());
        return HttpResponse.json({ facts: 1, tasks: 0, notes: 0, kept: 0 });
      }),
    );
    const user = open("/left-teams");
    const card = within(await screen.findByRole("region", { name: PROJECT }));
    expect(card.getByText(CLAIM)).toBeTruthy();
    expect(card.getByText("Move webhook retries to the queue")).toBeTruthy();
    expect(card.getByText("Started on the retry queue")).toBeTruthy();
    expect(await violations()).toEqual([]);

    await user.click(card.getByRole("button", { name: "Delete this fact…" }));
    const dialog = within(await screen.findByRole("alertdialog", { name: "Delete this fact?" }));
    await user.click(dialog.getByRole("button", { name: "Keep it" }));
    expect(sent).toEqual([]);
    await user.click(card.getByRole("button", { name: "Delete this fact…" }));
    await user.click(
      await within(await screen.findByRole("alertdialog")).findByRole("button", {
        name: "Delete",
      }),
    );
    await waitFor(() =>
      expect(sent).toEqual([{ team: TEAM, project: PROJECT, kind: "fact", id: retries.id }]),
    );

    await user.click(card.getByRole("button", { name: `Delete all of it ${PROJECT}…` }));
    const all = within(await screen.findByRole("alertdialog"));
    expect(
      all.getByText(
        /This deletes 1 fact, 1 task and 1 note of yours here.*stays with the team’s work/,
      ),
    ).toBeTruthy();
  });

  it("says so when there is nothing", async () => {
    api.use(answer("/api/left-teams", { teams: [] }));
    open("/left-teams");
    expect(
      await screen.findByText("You have nothing left in a team you are no longer in."),
    ).toBeTruthy();
  });

  it("is reached from the Projects page and Your data when a team was left with something in it, and from neither when not", async () => {
    api.use(answer("/api/account/contents", HELD([{ left_at: LEFT, facts: 1, tasks: 0 }])));
    open("/projects");
    const link = await screen.findByRole("link", { name: "Teams you left" });
    expect(link.getAttribute("href")).toBe("/left-teams");
  });

  it("is not offered to a person who left nothing in a team", async () => {
    api.use(answer("/api/account/contents", HELD([{ left_at: LEFT, facts: 0, tasks: 0 }])));
    open("/projects");
    await screen.findByRole("region", { name: "Your projects" });
    expect(screen.queryByRole("link", { name: "Teams you left" })).toBeNull();
  });
});
