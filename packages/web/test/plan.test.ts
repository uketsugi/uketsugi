// @vitest-environment jsdom
import { API_CSRF_HEADER, type BillingPage } from "@uketsugi/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { capabilities, session } from "./fixtures.ts";
import { answer, api, mockApi, open, violations } from "./support.ts";

const leaveFor = vi.hoisted(() => vi.fn());
vi.mock("../src/leave.ts", () => ({ leaveFor }));

const selling = {
  ...capabilities,
  edition: "hosted",
  features: { ...capabilities.features, billing: true },
};

const OFFERS: BillingPage["offers"] = [
  {
    plan: "personal",
    name: "Personal",
    price_cents: 1200,
    per_seat: false,
    min_seats: 1,
    why_not: null,
  },
  { plan: "team", name: "Team", price_cents: 2000, per_seat: true, min_seats: 2, why_not: null },
];

const FREE: BillingPage = {
  plan: {
    id: "free",
    name: "Free",
    price_cents: 0,
    per_seat: false,
    seats: 1,
    min_seats: 1,
    held_by: "person",
  },
  people: 1,
  limits: { per_minute: 60, reads: 300, writes: 50, stored: 500 },
  used: { this_minute: 0, reads_today: 120, writes_today: 7, stored: 31 },
  day_resets_at: "2026-03-03T00:00:00.000Z",
  subscription: null,
  other_subscription: null,
  notice: null,
  offers: OFFERS,
};

const TEAM: BillingPage = {
  ...FREE,
  plan: {
    id: "team",
    name: "Team",
    price_cents: 2000,
    per_seat: true,
    seats: 3,
    min_seats: 2,
    held_by: "organization",
  },
  people: 3,
  limits: { per_minute: 120, reads: 9000, writes: 1500, stored: 10000 },
  subscription: {
    name: "Team",
    held_by: "organization",
    amount_cents: 6000,
    renews_at: "2026-04-01T00:00:00.000Z",
    ends_at: null,
    payment_failed: false,
    can_manage: true,
  },
  offers: [],
};

type Sent = { path: string; body: unknown; csrf: string | null };

function provider(sent: Sent[]) {
  const link = (path: string, url: string) =>
    http.post(`*${path}`, async ({ request }) => {
      sent.push({ path, body: await request.json(), csrf: request.headers.get(API_CSRF_HEADER) });
      return HttpResponse.json({ url });
    });
  return [
    link("/api/billing/checkout", "https://pay.example/session"),
    link("/api/billing/portal", "https://pay.example/portal"),
  ];
}

describe("Plan", () => {
  mockApi();
  beforeEach(() => leaveFor.mockReset());

  it("is in the menu only where the edition sells plans", async () => {
    open("/facts");
    const menu = within(await screen.findByRole("navigation", { name: "Pages" }));
    expect(menu.queryByRole("link", { name: "Plan" })).toBeNull();
  });

  it("shows a person on Free what they used today and what they may buy, and sends them to the provider to buy Personal with nothing about a card", async () => {
    const sent: Sent[] = [];
    api.use(answer("/api/capabilities", selling), answer("/api/billing", FREE), ...provider(sent));
    const user = open("/plan");
    expect(await screen.findByRole("heading", { name: "Free" })).toBeTruthy();
    expect(screen.getByText("120 of 300")).toBeTruthy();
    expect(screen.getByText("31 of 500")).toBeTruthy();
    const menu = within(screen.getByRole("navigation", { name: "Pages" }));
    expect(menu.getByRole("link", { name: "Plan" })).toBeTruthy();
    expect(await violations()).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Buy Personal" }));
    await waitFor(() => expect(leaveFor).toHaveBeenCalledWith("https://pay.example/session"));
    expect(sent).toEqual([
      { path: "/api/billing/checkout", body: { plan: "personal" }, csrf: session.csrf },
    ]);
  });

  it("buys Team for the seats typed, never fewer than two", async () => {
    const sent: Sent[] = [];
    api.use(answer("/api/capabilities", selling), answer("/api/billing", FREE), ...provider(sent));
    const user = open("/plan");
    const seats = await screen.findByLabelText("Seats of Team");
    const buy = screen.getByRole<HTMLButtonElement>("button", { name: "Buy Team" });
    expect((seats as HTMLInputElement).value).toBe("2");
    await user.clear(seats);
    await user.type(seats, "1");
    await waitFor(() => expect(buy.disabled).toBe(true));
    await user.clear(seats);
    await user.type(seats, "5");
    await waitFor(() => expect(buy.disabled).toBe(false));
    await user.click(buy);
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]?.body).toEqual({ plan: "team", seats: 5 });
  });

  it("says why a plan cannot be bought and offers no button for it", async () => {
    const why = "Only your organization’s administrator buys Team.";
    const offers = [OFFERS[0], { ...OFFERS[1], why_not: why }] as BillingPage["offers"];
    api.use(answer("/api/capabilities", selling), answer("/api/billing", { ...FREE, offers }));
    open("/plan");
    expect(await screen.findByText(why)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Buy Team" })).toBeNull();
  });

  it("tells the buyer, beside Buy Team, what buying it ends and what goes back", async () => {
    const ends =
      "Your Personal plan ends when Team is paid for. The unused part of this month, $11.60, goes back to your card.";
    const offers = [OFFERS[0], { ...OFFERS[1], ends }] as BillingPage["offers"];
    api.use(answer("/api/capabilities", selling), answer("/api/billing", { ...FREE, offers }));
    open("/plan");
    const note = await screen.findByRole("note");
    expect(note.textContent).toBe(ends);
    expect(screen.getByRole("button", { name: "Buy Team" })).toBeTruthy();
    expect(screen.queryAllByRole("note")).toHaveLength(1);
  });

  it("shows what a paid plan costs and when it renews, and opens the provider's page to manage it", async () => {
    const sent: Sent[] = [];
    api.use(answer("/api/capabilities", selling), answer("/api/billing", TEAM), ...provider(sent));
    const user = open("/plan");
    expect(await screen.findByText(/\$20 a seat a month, 3 seats: \$60 a month/)).toBeTruthy();
    expect(screen.getByText(/It renews on April 1, 2026/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Manage billing" }));
    await waitFor(() => expect(leaveFor).toHaveBeenCalledWith("https://pay.example/portal"));
    expect(sent[0]?.csrf).toBe(session.csrf);
  });

  it("says that on a Team plan the day's reads and writes are the whole team's, and names nobody", async () => {
    api.use(answer("/api/capabilities", selling), answer("/api/billing", TEAM));
    open("/plan");
    expect(await screen.findByText("Facts and tasks you hold")).toBeTruthy();
    expect(screen.getByText("Reads today, your whole team")).toBeTruthy();
    expect(screen.getByText("Writes today, your whole team")).toBeTruthy();
    expect(screen.getByText(/counted for your whole team together, and name nobody/)).toBeTruthy();
    expect(screen.getByText("Facts and tasks you hold")).toBeTruthy();
  });

  it("says in the server's words, beside the figures, that no more is held, and says nothing where there is room", async () => {
    const words = "Free holds up to 500 facts and tasks and you hold 500, so no new one is saved.";
    api.use(answer("/api/capabilities", selling), answer("/api/billing", { ...FREE, full: words }));
    open("/plan");
    expect(await screen.findByText(words)).toBeTruthy();
  });

  it("says nothing of a full plan where the server does not", async () => {
    api.use(answer("/api/capabilities", selling), answer("/api/billing", FREE));
    open("/plan");
    expect(await screen.findByText("Facts and tasks you hold")).toBeTruthy();
    expect(screen.queryByText(/no new one is saved/)).toBeNull();
  });

  it("calls the day's reads and writes the person's own on a plan of their own", async () => {
    api.use(
      answer("/api/capabilities", selling),
      answer("/api/billing", { ...TEAM, plan: { ...TEAM.plan, held_by: "person" } }),
    );
    open("/plan");
    expect(await screen.findByText("Reads today")).toBeTruthy();
    expect(screen.queryByText(/whole team/)).toBeNull();
  });

  it("shows a team's administrator the people beside the seats, and says nothing of empty seats while they are all in use", async () => {
    api.use(answer("/api/capabilities", selling), answer("/api/billing", TEAM));
    open("/plan");
    expect(await screen.findByText("3 people in your team, 3 seats paid for.")).toBeTruthy();
    expect(screen.queryByText(/empty/)).toBeNull();
  });

  it("says that seats stand empty when somebody has left, that they are paid for, and how to lower them", async () => {
    api.use(answer("/api/capabilities", selling), answer("/api/billing", { ...TEAM, people: 2 }));
    open("/plan");
    expect(await screen.findByText("2 people in your team, 3 seats paid for.")).toBeTruthy();
    expect(
      screen.getByText(
        "1 seat stands empty, and you are paying for it. To pay for fewer, choose Manage billing and set the seats to 2.",
      ),
    ).toBeTruthy();
  });

  it("does not offer to lower seats below the fewest the plan bills, and says when there are more people than seats", async () => {
    const two = { ...TEAM, plan: { ...TEAM.plan, seats: 2 }, people: 1 };
    api.use(answer("/api/capabilities", selling), answer("/api/billing", two));
    open("/plan");
    expect(await screen.findByText("1 person in your team, 2 seats paid for.")).toBeTruthy();
    expect(screen.queryByText(/empty/)).toBeNull();
  });

  it("says when there are more people than seats, and that nobody new can join", async () => {
    api.use(answer("/api/capabilities", selling), answer("/api/billing", { ...TEAM, people: 5 }));
    open("/plan");
    expect(
      await screen.findByText(/more people than seats, so nobody new can join.*seats to 5 or more/),
    ).toBeTruthy();
  });

  it("says no renewal date under a payment that failed, and puts each use above its figure at phone width", async () => {
    const late = { ...TEAM.subscription!, payment_failed: true };
    api.use(
      answer("/api/capabilities", selling),
      answer("/api/billing", {
        ...TEAM,
        subscription: late,
        notice: "Your payment did not go through.",
      }),
    );
    open("/plan");
    expect(await screen.findByText("Your payment did not go through.")).toBeTruthy();
    expect(screen.queryByText(/It renews on/)).toBeNull();
    // The label is a column only from the small breakpoint up; below it label and figure stack.
    const label = screen.getByText("Reads today, your whole team");
    expect(label.className).toContain("sm:w-56");
    expect(label.className).not.toMatch(/(^|\s)w-56/);
    expect(label.parentElement?.className).toContain("flex-col");
    expect(screen.getByText(/120 of 9,000/).className).toContain("whitespace-nowrap");
  });

  it("shows what the provider charges a subscriber, not what a new buyer would pay: a price replaced since leaves them on the old one", async () => {
    const old = { ...TEAM.subscription!, amount_cents: 3000 };
    api.use(
      answer("/api/capabilities", selling),
      answer("/api/billing", { ...TEAM, subscription: old }),
    );
    open("/plan");
    expect(await screen.findByText(/\$10 a seat a month, 3 seats: \$30 a month/)).toBeTruthy();
  });

  it("opens the provider's page for the subscription asked for when a person pays for two", async () => {
    const sent: Sent[] = [];
    const own = {
      ...TEAM.subscription!,
      name: "Personal",
      held_by: "person" as const,
      amount_cents: 1200,
    };
    api.use(
      answer("/api/capabilities", selling),
      answer("/api/billing", { ...TEAM, other_subscription: own }),
      ...provider(sent),
    );
    const user = open("/plan");
    expect(await screen.findByText(/Personal, your own: \$12 a month/)).toBeTruthy();
    const buttons = screen.getAllByRole("button", { name: "Manage billing" });
    expect(buttons).toHaveLength(2);
    await user.click(buttons[1]!);
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]?.body).toEqual({ held_by: "person" });
    await user.click(buttons[0]!);
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]?.body).toEqual({ held_by: "organization" });
  });

  it("says a plan that was cancelled ends, and a payment that failed, in the server's words", async () => {
    const ends = { ...TEAM.subscription!, renews_at: null, ends_at: "2026-04-01T00:00:00.000Z" };
    api.use(
      answer("/api/capabilities", selling),
      answer("/api/billing", {
        ...TEAM,
        subscription: ends,
        notice: "Your last payment did not go through.",
      }),
    );
    open("/plan");
    expect(
      await screen.findByText(/This plan ends on April 1, 2026. You will not be charged again/),
    ).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe("Your last payment did not go through.");
  });

  it("makes nothing of the browser coming back from the provider: it waits for the plan to show", async () => {
    api.use(answer("/api/capabilities", selling), answer("/api/billing", FREE));
    open("/plan?checkout=done");
    expect(await screen.findByText(/Your payment is being confirmed/)).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Free" })).toBeTruthy();
  });

  it("says nothing was charged when the person left the provider's page", async () => {
    api.use(answer("/api/capabilities", selling), answer("/api/billing", FREE));
    open("/plan?checkout=cancelled");
    expect(await screen.findByText("Nothing was bought and nothing was charged.")).toBeTruthy();
  });
});
