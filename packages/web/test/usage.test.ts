// @vitest-environment jsdom
import type { Usage } from "@uketsugi/contracts";
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { capabilities } from "./fixtures.ts";
import { answer, api, mockApi, open } from "./support.ts";

const USED: Usage = {
  held_by: "person",
  limits: { reads: 300, writes: 50, stored: 1000 },
  used: { reads_today: 12, writes_today: 50, stored: 46 },
  day_resets_at: "2026-02-03T00:00:00.000Z",
};

describe("What a person has used, on the Facts page", () => {
  mockApi();

  it("shows the day's reads and writes and what is held, and when the day starts again, where no plan is sold", async () => {
    api.use(
      answer("/api/capabilities", {
        ...capabilities,
        features: { ...capabilities.features, billing: false, usage: true },
      }),
      answer("/api/usage", USED),
    );
    open("/facts");
    expect(await screen.findByText("Writes today")).toBeTruthy();
    expect(screen.getByText("50 of 50")).toBeTruthy();
    expect(screen.getByText("12 of 300")).toBeTruthy();
    expect(screen.getByText("46 of 1,000")).toBeTruthy();
    expect(
      screen.getByText(/start again (today|tomorrow|\w+ \d+ \w+) at \d+:\d\d [AP]M \(in /),
    ).toBeTruthy();
  });

  it("shows nothing of it on a server that does not count the day", async () => {
    open("/facts");
    expect(await screen.findByRole("heading", { name: "Facts" })).toBeTruthy();
    expect(screen.queryByText("Writes today")).toBeNull();
  });
});
