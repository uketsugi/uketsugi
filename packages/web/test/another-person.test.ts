// @vitest-environment jsdom
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { App } from "../src/app.tsx";
import {
  CLAIM,
  hostedCapabilities,
  idempotency,
  retries,
  session,
  unauthorized,
} from "./fixtures.ts";
import { answer, api, mockApi } from "./support.ts";

const NEXT = String(idempotency.claim);
const SECRET = `ukv_${"a".repeat(48)}`;
const HELD = {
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
};

/**
 * The dashboard opened at Facts for the first person, with the facts of the next person held back
 * once `next()` is called. Returns what moves the page and lets the next person's answer go.
 */
async function firstPersonAtFacts() {
  let released: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    released = resolve;
  });
  let second = false;
  api.use(
    answer("/api/capabilities", hostedCapabilities),
    http.get("*/api/facts", async () => {
      if (!second) return HttpResponse.json({ facts: [retries], next: null });
      await gate;
      return HttpResponse.json({ facts: [idempotency], next: null });
    }),
  );
  const history = createMemoryHistory({ initialEntries: ["/facts"] });
  render(createElement(App, { history }));
  const user = userEvent.setup();
  expect(await screen.findByText(CLAIM)).toBeTruthy();
  return {
    history,
    user,
    next: () => {
      second = true;
    },
    release: released,
  };
}

/** Whoever comes next, at Facts: the first person's claim is never there, and the next person's comes. */
async function onlyTheNextPersonsFacts(release: () => void) {
  expect(await screen.findByRole("heading", { name: "Facts", level: 1 })).toBeTruthy();
  expect(screen.queryByText(CLAIM)).toBeNull();
  release();
  expect(await screen.findByText(NEXT)).toBeTruthy();
  expect(screen.queryByText(CLAIM)).toBeNull();
}

/** Somebody else's session is what the server answers from now on, and this tab is told it is visible again. */
function theTabIsBackAsSomebodyElse() {
  api.use(answer("/api/session", { ...session, person: "Eli" }));
  window.dispatchEvent(new Event("visibilitychange"));
}

describe("What one person read is not kept for the next", () => {
  mockApi();

  it("after a session that ended under an open page, when another person's session is there on return", async () => {
    const first = await firstPersonAtFacts();
    // The page left for is the one that learns the session has ended; Facts is not asked again.
    await first.user.click(screen.getByRole("link", { name: "Tasks" }));
    await screen.findByRole("heading", { name: "Tasks", level: 1 });
    api.use(answer("/api/session", unauthorized, 401), answer("/api/tasks", unauthorized, 401));
    window.dispatchEvent(new Event("visibilitychange"));
    expect(await screen.findByRole("heading", { name: "You are signed out" })).toBeTruthy();
    first.next();
    api.use(answer("/api/tasks", { tasks: [], matched: 0 }));
    theTabIsBackAsSomebodyElse();
    await first.user.click(await screen.findByRole("link", { name: "Facts" }));
    await onlyTheNextPersonsFacts(first.release);
  });

  it("after the person joins a team", async () => {
    const first = await firstPersonAtFacts();
    api.use(
      http.post("*/api/team/join/look", () =>
        HttpResponse.json({
          team: "Ana",
          people: 3,
          your_name: "Bob",
          unreadable_facts: 0,
          ends: null,
          refusal: null,
        }),
      ),
      http.post("*/api/team/join", () => HttpResponse.json({ already: false })),
    );
    first.history.push(`/join#${SECRET}`);
    await first.user.click(await screen.findByRole("button", { name: "Join Ana’s team" }));
    expect(await screen.findByRole("heading", { name: "Projects" })).toBeTruthy();
    first.next();
    await first.user.click(screen.getByRole("link", { name: "Facts" }));
    await onlyTheNextPersonsFacts(first.release);
  });

  it("after the person leaves their team", async () => {
    const first = await firstPersonAtFacts();
    api.use(
      answer("/api/account/contents", HELD),
      http.post("*/api/team/leave", () => new HttpResponse(null, { status: 204 })),
    );
    await first.user.click(screen.getByRole("link", { name: "Groups" }));
    await first.user.click(await screen.findByRole("button", { name: "Leave this team…" }));
    await first.user.click(await screen.findByRole("button", { name: "Leave the team" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    first.next();
    await first.user.click(await screen.findByRole("link", { name: "Facts" }));
    await onlyTheNextPersonsFacts(first.release);
  });

  it("after the person deletes their account, when another person's session is there on return", async () => {
    const first = await firstPersonAtFacts();
    api.use(
      answer("/api/account/contents", HELD),
      http.delete("*/api/account", () => {
        api.use(answer("/api/session", unauthorized, 401));
        return HttpResponse.json({ facts: 0, tasks: 0, sessions: 0, credentials_ended: 1 });
      }),
    );
    await first.user.click(screen.getByRole("link", { name: "Your data" }));
    const card = within(await screen.findByRole("region", { name: "Delete your account" }));
    await first.user.type(
      await card.findByLabelText("The words that delete the account"),
      "delete my account",
    );
    await first.user.click(card.getByRole("button", { name: "Delete my account…" }));
    await first.user.click(
      await screen.findByRole("button", { name: "Delete my account and everything in it" }),
    );
    expect(await screen.findByRole("heading", { name: "Your account is deleted" })).toBeTruthy();
    first.next();
    theTabIsBackAsSomebodyElse();
    await first.user.click(await screen.findByRole("link", { name: "Facts" }));
    await onlyTheNextPersonsFacts(first.release);
  });
});
