// @vitest-environment jsdom
import type { AccountContents } from "@uketsugi/contracts";
import type { ApiProject } from "@uketsugi/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { PROJECT, projects } from "./fixtures.ts";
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

const FERRY_KEY = "me/ferry-notes";
const FERRY_ROW: ApiProject = {
  key: FERRY_KEY,
  kind: "named",
  name: null,
  names: [],
  facts: 0,
  treatment: "private",
  chosen: true,
};

/** Opens the Projects page and deletes the project, sure of the question. */
async function deleteIt() {
  const user = open("/projects");
  await user.click(await screen.findByRole("button", { name: `Delete ${PROJECT}…` }));
  const dialog = within(await screen.findByRole("alertdialog", { name: "Delete this project?" }));
  await user.click(dialog.getByRole("button", { name: "Delete the project" }));
}

describe("Deleting a project", () => {
  mockApi();
  beforeEach(() =>
    api.use(
      answer("/api/projects/contents", {
        project: PROJECT,
        facts: 2,
        tasks: 0,
        tasks_kept: 0,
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

  it("says which of the tasks of a person taken out of the group go and which stay with it", async () => {
    api.use(
      answer("/api/account/contents", HELD([])),
      answer("/api/projects/contents", {
        project: PROJECT,
        facts: 1,
        tasks: 1,
        tasks_kept: 3,
        sessions: 0,
        others_facts: 0,
        others_tasks: 0,
      }),
    );
    const user = open("/projects");
    await user.click(await screen.findByRole("button", { name: `Delete ${PROJECT}…` }));
    const dialog = within(await screen.findByRole("alertdialog", { name: "Delete this project?" }));
    expect(
      await dialog.findByText(/This deletes 1 fact, 1 task and 0 sessions of yours here/),
    ).toBeTruthy();
    expect(
      dialog.getByText(
        /3 tasks of yours stay with the group too, for somebody else has taken them up, written in them or closed them\./,
      ),
    ).toBeTruthy();
  });

  it("says no more that a project is made once the project has been deleted", async () => {
    api.use(
      answer("/api/projects/contents", {
        project: FERRY_KEY,
        facts: 0,
        tasks: 0,
        tasks_kept: 0,
        sessions: 0,
        others_facts: 0,
        others_tasks: 0,
      }),
      answer("/api/account/contents", {
        facts: 0,
        tasks: 0,
        sessions: 0,
        task_notes: 0,
        confirmations: 0,
        groups: [],
        others_facts: 0,
        others_tasks: 0,
        left_teams: [],
        blocked: null,
      }),
      http.post("*/api/projects", () => {
        api.use(
          answer("/api/projects", { ...projects, projects: [...projects.projects, FERRY_ROW] }),
        );
        return HttpResponse.json(FERRY_ROW, { status: 201 });
      }),
      http.delete("*/api/projects", () => {
        api.use(answer("/api/projects", projects));
        return HttpResponse.json({
          project: FERRY_KEY,
          facts: 0,
          tasks: 0,
          tasks_kept: 0,
          sessions: 0,
        });
      }),
    );
    const user = open("/projects");
    await user.type(await screen.findByRole("textbox", { name: "Slug" }), "ferry-notes{Enter}");
    expect(await screen.findByText(/^me\/ferry-notes is made\./)).toBeTruthy();
    await user.click(await screen.findByRole("button", { name: `Delete ${FERRY_KEY}…` }));
    const dialog = within(await screen.findByRole("alertdialog", { name: "Delete this project?" }));
    await user.click(dialog.getByRole("button", { name: "Delete the project" }));
    await waitFor(() => expect(screen.queryByText(/ferry-notes is made\./)).toBeNull());
    expect(
      screen.queryByText(`The uketsugi project for this directory is \`${FERRY_KEY}\`.`),
    ).toBeNull();
  });

  it("says after a deletion what went and what stayed with the group, and nothing new where nothing stayed", async () => {
    api.use(
      answer("/api/account/contents", HELD([])),
      http.delete("*/api/projects", () =>
        HttpResponse.json({ project: PROJECT, facts: 1, tasks: 1, tasks_kept: 3, sessions: 0 }),
      ),
    );
    await deleteIt();
    expect(
      await screen.findByText(
        `${PROJECT} is deleted: 1 fact and 1 task went. 3 tasks of yours stayed with the group, which had taken them up.`,
      ),
    ).toBeTruthy();
  });

  it("says nothing new after a deletion where no task stayed", async () => {
    api.use(
      answer("/api/account/contents", HELD([])),
      http.delete("*/api/projects", () =>
        HttpResponse.json({ project: PROJECT, facts: 2, tasks: 0, tasks_kept: 0, sessions: 7 }),
      ),
    );
    await deleteIt();
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(screen.queryByText(/stayed with the group/)).toBeNull();
  });
});
