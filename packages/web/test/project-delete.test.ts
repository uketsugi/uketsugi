// @vitest-environment jsdom
import type { AccountContents } from "@uketsugi/contracts";
import { screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { PROJECT } from "./fixtures.ts";
import { answer, api, mockApi, open } from "./support.ts";

const HELD = (left_teams: AccountContents["left_teams"]): AccountContents => ({
  facts: 2,
  tasks: 0,
  sessions: 7,
  task_notes: 0,
  confirmations: 0,
  groups: [],
  others_facts: 0,
  others_tasks: 0,
  left_teams,
  blocked: null,
});

describe("Deleting a project", () => {
  mockApi();
  beforeEach(() =>
    api.use(
      answer("/api/projects/contents", {
        project: PROJECT,
        facts: 2,
        tasks: 0,
        sessions: 7,
        others_facts: 0,
        others_tasks: 0,
      }),
    ),
  );

  it("says what it does not delete: what was shared with a team the person has left", async () => {
    api.use(
      answer(
        "/api/account/contents",
        HELD([{ left_at: "2027-03-03T12:00:00.000Z", facts: 44, tasks: 1 }]),
      ),
    );
    const user = open("/projects");
    await user.click(await screen.findByRole("button", { name: `Delete ${PROJECT}…` }));
    const dialog = within(await screen.findByRole("alertdialog", { name: "Delete this project?" }));
    expect(
      await dialog.findByText(
        /This does not delete 44 facts and 1 task you shared with a team you have left: they stay with that team, under your name, until you delete them on the Teams you left page or delete your account\./,
      ),
    ).toBeTruthy();
  });

  it("says nothing of it to a person who has left no team", async () => {
    api.use(answer("/api/account/contents", HELD([])));
    const user = open("/projects");
    await user.click(await screen.findByRole("button", { name: `Delete ${PROJECT}…` }));
    const dialog = within(await screen.findByRole("alertdialog", { name: "Delete this project?" }));
    expect(await dialog.findByText(/This deletes /)).toBeTruthy();
    expect(dialog.queryByText(/This does not delete/)).toBeNull();
  });
});
