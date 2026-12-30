// @vitest-environment jsdom
import { type BillingPage } from "@uketsugi/contracts";
import { screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { answer, api, mockApi, open } from "./support.ts";
import { selling, FREE, TEAM } from "./plan-fixtures.ts";

const leaveFor = vi.hoisted(() => vi.fn());
vi.mock("../src/leave.ts", () => ({ leaveFor }));

describe("What the Plan page says before buying and after a plan ended", () => {
  mockApi();
  beforeEach(() => leaveFor.mockReset());

  it("says before buying what each plan costs and gives, once for each plan with its button, the one the person is on marked", async () => {
    api.use(answer("/api/capabilities", selling), answer("/api/billing", FREE));
    open("/plan");
    const personal = within(await screen.findByRole("region", { name: "Personal plan" }));
    expect(personal.getByText("$12 a month")).toBeTruthy();
    expect(personal.getByText("300 calls a minute")).toBeTruthy();
    expect(personal.getByRole("button", { name: "Buy Personal" })).toBeTruthy();
    const team = within(screen.getByRole("region", { name: "Team plan" }));
    expect(team.getByText("$20 a seat a month, at least 2 seats")).toBeTruthy();
    expect(team.getByLabelText("Seats of Team")).toBeTruthy();
    expect(screen.getAllByText("$12 a month")).toHaveLength(1);
    const free = within(screen.getByRole("region", { name: "Free plan" }));
    expect(free.getByRole("heading", { name: "Free (yours)" })).toBeTruthy();
    expect(free.queryByRole("button")).toBeNull();
  });

  it("folds the bounds nobody ordinarily meets behind one sentence, shut at first and open by keyboard, and says the limit note once", async () => {
    api.use(answer("/api/capabilities", selling), answer("/api/billing", FREE));
    const user = open("/plan");
    const fold = await screen.findByRole("button", {
      name: "The limits behind that, on every plan",
    });
    expect(fold.getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByText(FREE.guards.says)).toBeTruthy();
    expect(screen.queryByText("At most 100 invitations made and not yet used")).toBeNull();
    expect(screen.getAllByText(FREE.limits_note)).toHaveLength(1);
    fold.focus();
    await user.keyboard("{Enter}");
    expect(await screen.findByText("At most 100 invitations made and not yet used")).toBeTruthy();
    expect(screen.getAllByText(FREE.guards.says)).toHaveLength(1);
  });

  it("says in a sentence that the person is on Free, not one bare word", async () => {
    api.use(answer("/api/capabilities", selling), answer("/api/billing", FREE));
    open("/plan");
    expect(await screen.findByText("You are on Free.")).toBeTruthy();
  });

  it("says what became of a plan that ended here and the provider has not confirmed, with Manage billing and no price or date", async () => {
    const ended = "Your Personal plan has ended here. Cancel it at the provider if this stays.";
    api.use(
      answer("/api/billing", {
        ...FREE,
        subscription: {
          ...TEAM.subscription!,
          renews_at: null,
          ends_at: null,
          ended,
          resume: null,
        },
      }),
    );
    open("/plan");
    expect(await screen.findByText(ended)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Manage billing" })).toBeTruthy();
    expect(screen.queryByText(/renews on|This plan ends on/)).toBeNull();
    // The short word stands beside the two Buy buttons only, not beside a plan that has ended.
    expect(screen.getAllByText(FREE.refunds.short)).toHaveLength(2);
  });

  it("says beside the plan the person stands on what became of another that ended here and may still charge", async () => {
    const ended = "Your Personal plan has ended here. Cancel it at the provider if this stays.";
    api.use(
      answer("/api/billing", {
        ...TEAM,
        other_subscription: {
          ...TEAM.subscription!,
          held_by: "person",
          renews_at: null,
          ends_at: null,
          ended,
        },
      }),
    );
    open("/plan");
    expect(await screen.findByText(ended)).toBeTruthy();
    expect(screen.getByRole("heading", { name: "A plan that has ended" })).toBeTruthy();
    expect(screen.queryByText("Another plan you pay for")).toBeNull();
    // Beside an ended plan Manage billing says what to do there, and nothing of seats.
    expect(screen.getByText("Cancel it at the payment provider.")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Manage billing" }).length).toBe(2);
  });

  it("says the short word on refunds beside each Buy and the whole rule once", async () => {
    api.use(answer("/api/capabilities", selling), answer("/api/billing", FREE));
    open("/plan");
    expect((await screen.findAllByText(FREE.refunds.short)).length).toBe(2);
    expect(screen.getAllByText(FREE.refunds.whole)).toHaveLength(1);
  });

  it("says, beside Manage billing of a plan that was cancelled, how it is renewed", async () => {
    const cancelled: BillingPage = {
      ...TEAM,
      subscription: {
        ...TEAM.subscription!,
        ends_at: "2026-04-01T00:00:00.000Z",
        renews_at: null,
        resume: "Renew it in Manage billing.",
      },
    };
    api.use(answer("/api/billing", cancelled));
    open("/plan");
    expect(await screen.findByText(TEAM.refunds.short)).toBeTruthy();
    expect(screen.getByText("Renew it in Manage billing.")).toBeTruthy();
  });

  it("tells a team's administrator whose card pays, in the server's words", async () => {
    const card = "Bram, who bought this plan, gave the card that pays for it.";
    api.use(
      answer("/api/capabilities", selling),
      answer("/api/billing", { ...TEAM, subscription: { ...TEAM.subscription!, card } }),
    );
    open("/plan");
    expect(await screen.findByText(card)).toBeTruthy();
  });
});
