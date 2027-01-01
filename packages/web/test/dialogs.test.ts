// @vitest-environment jsdom
import { type FactDetail, type Showing } from "@uketsugi/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { retries, retriesDetail } from "./fixtures.ts";
import { answer, api, mockApi, open } from "./support.ts";

const BIG = `a very long fact. ${"It goes on. ".repeat(2000)}`;
const offer: Showing = {
  state: "offer",
  kind: "fact",
  group: "everyone in your organization",
  token: "text-one",
  said: { claim: BIG, detail: null, question: null, citations: [] },
  merged: [],
  released: [],
  words: "none",
};
const detail: FactDetail = {
  ...retriesDetail,
  fact: { ...retries, audience: "private" },
  showing: offer,
};

/** Makes the dialog's region as tall as its text is, in a browser that draws it, which jsdom does not. */
function drawnAs(scrollHeight: number, clientHeight: number): void {
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(scrollHeight);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(clientHeight);
}

async function openShow() {
  api.use(answer(`/api/facts/${retries.id}`, detail));
  const user = open(`/facts?fact=${retries.id}`);
  await user.click(
    await screen.findByRole("button", { name: "Show this fact to everyone in your organization…" }),
  );
  return screen.findByRole("alertdialog", {
    name: "Show this fact to everyone in your organization?",
  });
}

describe("a dialog that asks before a change", () => {
  mockApi();
  afterEach(() => vi.restoreAllMocks());

  it("is described by its question and not by the text it asks about, which is in a region with a name", async () => {
    const dialog = await openShow();
    const described = (dialog.getAttribute("aria-describedby") ?? "")
      .split(" ")
      .map((id) => document.getElementById(id)?.textContent ?? "")
      .join(" ");
    expect(described).toBe(
      "Everyone in the group will read this, under your name. Your own words in it are read only where you choose to show them:",
    );
    const region = within(dialog).getByRole("region", { name: /Everything it says/ });
    expect(region.textContent).toContain(BIG);
  });

  it("puts the focus on the button that leaves things as they are where the text fits", async () => {
    drawnAs(100, 300);
    const dialog = await openShow();
    await waitFor(() =>
      expect(document.activeElement).toBe(
        within(dialog).getByRole("button", { name: "Keep it private" }),
      ),
    );
    // Nothing scrolls, so the text is not a stop on the way round by keyboard.
    expect(within(dialog).getByRole("region", { name: /Everything it says/ }).tabIndex).toBe(-1);
  });

  it("puts the focus on the region that scrolls where the text does not fit, so that it can be read by keyboard first", async () => {
    drawnAs(5000, 300);
    const dialog = await openShow();
    const region = within(dialog).getByRole("region", { name: /Everything it says/ });
    await waitFor(() => expect(document.activeElement).toBe(region));
    expect(region.tabIndex).toBe(0);
  });
});
