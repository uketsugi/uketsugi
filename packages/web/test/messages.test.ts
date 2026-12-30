// @vitest-environment jsdom
import type { BillingPage, MessageList } from "@uketsugi/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { administered, BO } from "./group-fixtures.ts";
import { hostedCapabilities } from "./fixtures.ts";
import { answer, api, mockApi, open, violations } from "./support.ts";

const LATE: MessageList[number] = {
  id: "payment-late",
  weight: "act",
  line: "Your last payment for Personal did not go through.",
  link: { says: "See your plan", to: "/plan" },
};
const ENDED: MessageList[number] = {
  id: "plan-ended",
  weight: "know",
  line: "Your team’s Team plan ended on January 26, 2027.",
  link: { says: "See your plan", to: "/plan" },
};

const FREE_PAGE: BillingPage = {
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
  used: { this_minute: 0, reads_today: 0, writes_today: 0, stored: 0 },
  day_resets_at: "2026-03-03T00:00:00.000Z",
  subscription: null,
  other_subscription: null,
  notice: null,
  offers: [],
};

describe("what the server says on every page", () => {
  mockApi();

  it("shows a warning as an alert and a plain note as a status, each with its link", async () => {
    api.use(answer("/api/messages", [LATE, ENDED]));
    open("/facts");
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(LATE.line);
    expect(alert.querySelector("a")?.getAttribute("href")).toBe("/plan");
    expect(alert.querySelector("a")?.textContent).toBe("See your plan");
    expect(screen.getByText(ENDED.line).closest("p")?.getAttribute("role")).toBe("status");
    expect(await violations()).toEqual([]);
  });

  it("asks once and keeps the same element from page to page", async () => {
    let asked = 0;
    api.use(
      http.get("*/api/messages", () => {
        asked += 1;
        return HttpResponse.json([LATE]);
      }),
    );
    const user = open("/facts");
    const before = await screen.findByRole("alert");
    await user.click(screen.getByRole("link", { name: "Tasks" }));
    await screen.findByRole("heading", { name: "Tasks", level: 1 });
    await user.click(screen.getByRole("link", { name: "Projects" }));
    await screen.findByRole("heading", { name: "Projects", level: 1 });
    expect(screen.getByRole("alert")).toBe(before);
    expect(asked).toBe(1);
  });

  it("draws nothing where there is nothing to say", async () => {
    open("/facts");
    await screen.findByRole("heading", { name: "Facts", level: 1 });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("main").previousElementSibling?.tagName).toBe("HEADER");
  });

  it("leaves the page standing when the messages cannot be read", async () => {
    api.use(http.get("*/api/messages", () => HttpResponse.json({}, { status: 500 })));
    open("/facts");
    expect(await screen.findByRole("heading", { name: "Facts", level: 1 })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("draws no line on the Plan page, which says it all, and has the same element back after", async () => {
    api.use(
      answer("/api/messages", [LATE]),
      answer("/api/billing", FREE_PAGE),
      answer("/api/capabilities", {
        ...hostedCapabilities,
        features: { ...hostedCapabilities.features, billing: true },
      }),
    );
    const user = open("/facts");
    const before = await screen.findByRole("alert");
    await user.click(screen.getByRole("link", { name: "Plan" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(before.isConnected).toBe(true);
    await user.click(screen.getByRole("link", { name: "Facts" }));
    expect(await screen.findByRole("alert")).toBe(before);
  });

  it("asks again when what the person just did may have changed it: a hand-over", async () => {
    let asked = 0;
    let handed = false;
    api.use(
      answer("/api/groups", administered),
      http.post("*/api/administrator", () => {
        handed = true;
        return HttpResponse.json({ ...administered, administrator: false });
      }),
      http.get("*/api/messages", () => {
        asked += 1;
        return HttpResponse.json(handed ? [] : [LATE]);
      }),
    );
    const user = open("/groups");
    await screen.findByRole("alert");
    const form = within(await screen.findByRole("region", { name: "Hand the organization over" }));
    await user.selectOptions(form.getByLabelText("Hand the organization to"), BO.id);
    await user.click(form.getByRole("button", { name: "Hand over" }));
    await user.click(await screen.findByRole("button", { name: "Yes, hand it to Bo" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(asked).toBe(2);
  });
});
