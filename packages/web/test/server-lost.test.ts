// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { capabilities, CLAIM, retries, retriesDetail } from "./fixtures.ts";
import { answer, api, mockApi, open } from "./support.ts";

describe("a page whose server went away and came back", () => {
  mockApi();
  afterEach(() => vi.useRealTimers());

  it("finds the server again by itself, clears its error and its footer, and keeps what was typed", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
    api.use(answer("/api/capabilities", { ...capabilities, degraded: [] }));
    const user = open(`/facts?fact=${retries.id}`);
    await user.click(await screen.findByRole("button", { name: "Correct…" }));
    const claim = screen.getByRole("textbox", { name: "Claim" });
    await user.clear(claim);
    await user.type(claim, "half a sentence");

    // The server stops: everything it was asked for goes unanswered.
    api.use(
      http.get("*/api/*", () => HttpResponse.error()),
      http.get("*/api/session", () => HttpResponse.error()),
    );
    expect(await screen.findByText("server ready")).toBeTruthy();
    window.dispatchEvent(new Event("visibilitychange"));
    expect((await screen.findAllByText("The server could not be reached.")).length).toBeGreaterThan(
      0,
    );
    // The page and its footer agree: the footer does not say the server is ready.
    expect(screen.queryByText("server ready")).toBeNull();
    expect(screen.getByText("server not answering")).toBeTruthy();

    // The server is back. Nobody presses anything.
    api.resetHandlers();
    api.use(
      answer("/api/capabilities", { ...capabilities, degraded: [] }),
      answer(`/api/facts/${retries.id}`, retriesDetail),
    );
    await vi.advanceTimersByTimeAsync(10_000);
    await waitFor(() =>
      expect(screen.queryAllByText("The server could not be reached.")).toEqual([]),
    );
    expect(screen.getByText("server ready")).toBeTruthy();
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Claim" }).value).toBe(
      "half a sentence",
    );
  });

  /** Opens the page on a server that cannot be reached, and counts what is asked of /api/capabilities from then on. */
  async function outage() {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
    open("/facts");
    await screen.findByText(CLAIM);
    let asked = 0;
    api.use(
      http.get("*/api/capabilities", () => {
        asked += 1;
        return HttpResponse.error();
      }),
      http.get("*/api/facts", () => HttpResponse.error()),
    );
    window.dispatchEvent(new Event("visibilitychange"));
    await screen.findAllByText("The server could not be reached.");
    return () => asked;
  }

  it("asks less often the longer the server does not answer", async () => {
    const asked = await outage();
    await vi.advanceTimersByTimeAsync(300_000);
    // Every three seconds would be a hundred asks.
    expect(asked()).toBeGreaterThan(3);
    expect(asked()).toBeLessThan(15);
  });

  it("does not ask from a tab nobody sees, and asks at once when it is shown", async () => {
    const asked = await outage();
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    try {
      await vi.advanceTimersByTimeAsync(300_000);
      const whileHidden = asked();
      await vi.advanceTimersByTimeAsync(300_000);
      expect(asked()).toBe(whileHidden);
      Object.defineProperty(document, "hidden", { value: false, configurable: true });
      window.dispatchEvent(new Event("visibilitychange"));
      await waitFor(() => expect(asked()).toBe(whileHidden + 1));
    } finally {
      Reflect.deleteProperty(document, "hidden");
    }
  });
});
