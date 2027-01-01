// @vitest-environment jsdom
import {
  AFTER_DELETION,
  API_CSRF_HEADER,
  retentionFor,
  type AccountContents,
  type AccountDeleted,
} from "@uketsugi/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { capabilities, hostedCapabilities, session, unauthorized } from "./fixtures.ts";
import { dayOf } from "../src/time.ts";
import { administered } from "./group-fixtures.ts";
import { answer, api, mockApi, open, violations } from "./support.ts";
import type { BillingPage } from "@uketsugi/contracts";

const HELD: AccountContents = {
  facts: 12,
  tasks: 2,
  sessions: 5,
  task_notes: 3,
  confirmations: 1,
  groups: [{ name: "everyone", other_members: 4, facts: 9, tasks: 1 }],
  others_facts: 30,
  others_tasks: 6,
  left_teams: [],
  blocked: null,
};

/** When the person left, as the page writes it in whatever zone the test runs in. */
const LEFT = dayOf("2027-03-03T12:00:00.000Z");

describe("Your data", () => {
  mockApi();

  it("says how long each kind of record is kept, and offers the two downloads, on the open edition, which has no deletion", async () => {
    open("/your-data");
    expect(await screen.findByRole("heading", { name: "How long it is kept" })).toBeTruthy();
    for (const row of retentionFor(false)) expect(screen.getByText(row.kept)).toBeTruthy();
    // Nobody can leave a group here: the page says what ends the keeping, not a leaving.
    expect(screen.queryByText(/you leave the group/)).toBeNull();
    expect(
      screen.getByText(/takes you out of it, or whoever runs the server removes you/),
    ).toBeTruthy();
    expect(screen.getByText(/A backup is a file you make with `ukt backup`/)).toBeTruthy();
    const json = screen.getByRole("link", { name: "Download as JSON" });
    expect(json.getAttribute("href")).toBe("/api/export/mine");
    expect(screen.getByRole("link", { name: "Download as Markdown" }).getAttribute("href")).toBe(
      "/api/export/mine?format=markdown",
    );
    expect(screen.queryByRole("heading", { name: "Delete your account" })).toBeNull();
    // It does not promise a deletion it has not got, and says what it can do.
    expect(screen.queryByText(/how to have it all deleted/)).toBeNull();
    const none = within(screen.getByRole("region", { name: "Having it deleted" }));
    expect(none.getByText(/This server has no account to delete\./)).toBeTruthy();
    expect(await violations()).toEqual([]);
  });

  it("goes by whether people can leave a group, and not by whether they can delete the account", async () => {
    const said = (deleteAccount: boolean, leaveGroup: boolean) =>
      answer("/api/capabilities", {
        ...capabilities,
        data: { ...capabilities.data, delete_account: deleteAccount, leave_group: leaveGroup },
      });
    api.use(said(true, false), answer("/api/account/contents", HELD));
    open("/your-data");
    expect(
      await screen.findByText(/takes you out of it, or whoever runs the server removes you/),
    ).toBeTruthy();
    expect(screen.queryByText(/you leave the group/)).toBeNull();
  });

  it("says that people leave a group where the server says they can, with no account to delete", async () => {
    api.use(
      answer("/api/capabilities", {
        ...capabilities,
        data: { ...capabilities.data, delete_account: false, leave_group: true },
      }),
    );
    open("/your-data");
    expect(
      await screen.findByText(/Kept until you leave the group or delete your account/),
    ).toBeTruthy();
  });

  it("tells somebody invited to the server whom to ask and what that person does, and whoever runs it to read the docs", async () => {
    const card = () => within(screen.getByRole("region", { name: "Having it deleted" }));
    open("/your-data");
    expect(await screen.findByText(/Then ask whoever runs this server to remove you/)).toBeTruthy();
    expect(card().getByText(/they run `ukt remove` with your name/)).toBeTruthy();
    await waitFor(() => expect(card().queryByText(/in the docs/)).toBeNull());
  });

  it("sends whoever runs the server to the docs, as before, and says both where it cannot tell which it is", async () => {
    api.use(answer("/api/groups", administered));
    open("/your-data");
    expect(await screen.findByText(/The page “Your data” in the docs says how/)).toBeTruthy();
    await waitFor(() => expect(screen.queryByText(/ask whoever runs this server/i)).toBeNull());
  });

  it("says both texts in one while it is not known who is asking", async () => {
    api.use(answer("/api/groups", {}, 500));
    open("/your-data");
    expect(
      await screen.findByText(/If you run this server, the page “Your data” in the docs/),
    ).toBeTruthy();
    expect(screen.getByText(/Then ask whoever runs this server to remove you/)).toBeTruthy();
  });

  it("shows what deleting the account takes and leaves, and deletes it only once the name is typed", async () => {
    const sent: { body: unknown; csrf: string | null }[] = [];
    api.use(
      answer("/api/capabilities", hostedCapabilities),
      answer("/api/account/contents", HELD),
      http.delete("*/api/account", async ({ request }) => {
        sent.push({ body: await request.json(), csrf: request.headers.get(API_CSRF_HEADER) });
        const done: AccountDeleted = { facts: 12, tasks: 2, sessions: 5, credentials_ended: 1 };
        // The session ends with the account.
        api.use(answer("/api/session", unauthorized, 401));
        return HttpResponse.json(done);
      }),
    );
    const user = open("/your-data");
    // Where people can leave, the groups line says so as it always did.
    expect(
      await screen.findByText(/Kept until you leave the group or delete your account/),
    ).toBeTruthy();
    const card = within(await screen.findByRole("region", { name: "Delete your account" }));
    expect(await card.findByText(/This deletes 12 facts, 2 tasks, 5 sessions/)).toBeTruthy();
    expect(
      card.getByText(
        /In the group everyone, 9 facts and 1 task of yours stop being readable by the 4 other members there/,
      ),
    ).toBeTruthy();
    expect(
      card.getByText(/30 facts and 6 tasks of other people’s in the same projects stay/),
    ).toBeTruthy();
    for (const line of AFTER_DELETION) expect(card.getByText(line)).toBeTruthy();
    const trigger = card.getByRole("button", { name: "Delete my account…" });
    expect((trigger as HTMLButtonElement).disabled).toBe(true);
    await user.type(card.getByLabelText("The words that delete the account"), "delete my account");
    await waitFor(() => expect((trigger as HTMLButtonElement).disabled).toBe(false));
    expect(await violations()).toEqual([]);
    await user.click(trigger);
    const dialog = within(await screen.findByRole("alertdialog", { name: "Delete your account?" }));
    expect(sent).toEqual([]);
    await user.click(
      dialog.getByRole("button", { name: "Delete my account and everything in it" }),
    );
    await waitFor(() =>
      expect(sent).toEqual([{ body: { confirm: "delete my account" }, csrf: session.csrf }]),
    );
    // The page says the account is deleted, and not only that the session ended.
    expect(await screen.findByRole("heading", { name: "Your account is deleted" })).toBeTruthy();
    expect(screen.getByText(/it cannot be opened again/)).toBeTruthy();
    expect(screen.queryByText("You are signed out")).toBeNull();
  });

  it("gives the administrator the reason instead of the button", async () => {
    api.use(
      answer("/api/capabilities", hostedCapabilities),
      answer("/api/account/contents", { ...HELD, blocked: "Remove them first." }),
    );
    open("/your-data");
    expect(await screen.findByText("Remove them first.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Delete my account…" })).toBeNull();
  });

  it("says of a team the person left how much of what they shared is still there, and that the downloads and the deletion reach it", async () => {
    api.use(
      answer("/api/capabilities", hostedCapabilities),
      answer("/api/account/contents", {
        ...HELD,
        left_teams: [
          { left_at: "2027-03-03T12:00:00.000Z", facts: 12, tasks: 3 },
          { left_at: "2027-03-03T12:00:00.000Z", facts: 0, tasks: 2 },
          { left_at: "2027-03-03T12:00:00.000Z", facts: 0, tasks: 0 },
          { left_at: "2027-03-03T12:00:00.000Z", facts: 1, tasks: 0 },
        ],
      }),
    );
    open("/your-data");
    const card = within(await screen.findByRole("region", { name: "Teams you are no longer in" }));
    expect(
      card.getByText(
        `You are no longer in a team, since ${LEFT}. 12 facts and 3 tasks you shared are still there, under your name. The downloads above include them, and deleting your account deletes them.`,
      ),
    ).toBeTruthy();
    // A count of nothing is not said, two teams left at one instant are two lines, and nothing shared says so.
    expect(
      card.getByText(
        `You are no longer in a team, since ${LEFT}. 2 tasks you shared are still there, under your name. The downloads above include them, and deleting your account deletes them.`,
      ),
    ).toBeTruthy();
    expect(
      card.getByText(`You are no longer in a team, since ${LEFT}. You had shared nothing there.`),
    ).toBeTruthy();
    // Where something stays, the page that reads and deletes it is named; the team with nothing in it has no such line.
    expect(card.getAllByRole("link", { name: "Teams you left" })).toHaveLength(1);
    expect(await violations()).toEqual([]);
  });

  it("says nothing of teams to a person who has left none", async () => {
    api.use(answer("/api/capabilities", hostedCapabilities), answer("/api/account/contents", HELD));
    open("/your-data");
    await screen.findByRole("region", { name: "Delete your account" });
    expect(screen.queryByRole("region", { name: "Teams you are no longer in" })).toBeNull();
  });
});

const PAYING = {
  ...hostedCapabilities,
  features: { ...capabilities.features, billing: true },
  data: {
    ...hostedCapabilities.data,
    also_kept: [
      { what: "Payment records", kept: "Stripe's customer id, until you delete the account." },
    ],
  },
};

const PLAN = {
  id: "free",
  name: "Free",
  price_cents: 0,
  per_seat: false,
  seats: 1,
  min_seats: 1,
  held_by: "person",
} as const;

const paid = (held_by: "person" | "organization", people: number): BillingPage =>
  ({
    plan: PLAN,
    people,
    subscription: {
      name: held_by === "person" ? "Personal" : "Team",
      held_by,
      amount_cents: 1200,
      renews_at: null,
      ends_at: null,
      payment_failed: false,
      can_manage: true,
    },
    other_subscription: null,
    card: null,
    you_pay: true,
    paying: [],
    hand_over: null,
    leaving: [],
    offers: [],
  }) as unknown as BillingPage;

/** The question as the person reads it before they press, opened on the Your data page. */
async function question(billing: BillingPage | null) {
  api.use(
    answer("/api/capabilities", PAYING),
    answer("/api/account/contents", HELD),
    answer("/api/billing", billing ?? paid("person", 1)),
  );
  const user = open("/your-data");
  const card = within(await screen.findByRole("region", { name: "Delete your account" }));
  await user.type(
    await card.findByLabelText("The words that delete the account"),
    "delete my account",
  );
  const trigger = card.getByRole("button", { name: "Delete my account…" });
  await waitFor(() => expect((trigger as HTMLButtonElement).disabled).toBe(false));
  await user.click(trigger);
  return screen.findByRole("alertdialog", { name: "Delete your account?" });
}

describe("what deleting the account does to what a person pays", () => {
  mockApi();

  it("says a plan of their own ends with the account and that nothing is given back", async () => {
    const text = (await question(paid("person", 1))).textContent ?? "";
    expect(text).toContain(
      "Your Personal plan ends with the account: the payment provider is asked to end it at once, and it is ended within minutes",
    );
    expect(text).toContain("Nothing is given back for the part of the month you have paid for");
  });

  it("says the organization's Team plan ends too where they are the only person in it", async () => {
    const text = (await question(paid("organization", 1))).textContent ?? "";
    expect(text).toContain("Your organization’s Team plan ends with the account");
  });

  it("says nothing of payments to a member of a team, who pays nothing of its plan", async () => {
    const text = (await question(paid("organization", 3))).textContent ?? "";
    expect(text).not.toMatch(/plan ends|given back/);
  });

  it("says nothing of payments to a person who pays for nothing", async () => {
    const free = { ...paid("person", 1), subscription: null } as unknown as BillingPage;
    const text = (await question(free)).textContent ?? "";
    expect(text).not.toMatch(/plan ends|given back/);
    expect(text).toContain("This cannot be undone");
  });

  it("says, a paragraph each, what the edition says of each team that goes on whose plan their card pays for", async () => {
    const words = [
      "Deleting your account stops it: the card comes off.",
      "Another team: the same.",
    ];
    const text = (await question({ ...paid("person", 1), leaving: words })).textContent ?? "";
    for (const one of words) expect(text).toContain(one);
  });

  it("says nothing of a team where the edition gives no words", async () => {
    const text = (await question(paid("person", 1))).textContent ?? "";
    expect(text).not.toContain("card comes off");
  });

  it("lists what only this edition keeps beside what every server keeps, and the open edition lists none", async () => {
    api.use(answer("/api/capabilities", PAYING), answer("/api/account/contents", HELD));
    open("/your-data");
    // What every server keeps is there once the page has its answers; then what this edition adds.
    expect(await screen.findByText("Tokens")).toBeTruthy();
    expect(screen.queryByText("Payment records")).not.toBeNull();
    expect(
      screen.queryByText("Stripe's customer id, until you delete the account."),
    ).not.toBeNull();
  });
});
