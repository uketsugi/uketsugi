// @vitest-environment jsdom
import { API_CSRF_HEADER, type Reading } from "@uketsugi/contracts";
import { screen } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { capabilities, session } from "./fixtures.ts";
import { answer, api, mockApi, open, violations } from "./support.ts";

const MODEL = "google:gemini-3-flash";
const ON: Reading = { on: true, model: MODEL, turns: 0 };

describe("The switch for the model's reading, on the Activity page", () => {
  mockApi();

  it("says what is read, by what, what is kept and what is deleted, and turns it off with the CSRF value, then says what off means", async () => {
    const sent: { csrf: string | null; body: unknown }[] = [];
    api.use(
      answer("/api/capabilities", {
        ...capabilities,
        features: { ...capabilities.features, reading: true },
      }),
      answer("/api/reading", ON),
      http.post("*/api/reading", async ({ request }) => {
        sent.push({ csrf: request.headers.get(API_CSRF_HEADER), body: await request.json() });
        api.use(answer("/api/reading", { ...ON, on: false }));
        return HttpResponse.json({ on: false, model: MODEL, turns: 3 });
      }),
    );
    const user = open("/activity");
    expect(await screen.findByText("Reading your sessions: on")).toBeTruthy();
    expect(screen.getByText(new RegExp(`the model ${MODEL} reads what you typed`))).toBeTruthy();
    expect(screen.getByText(/The facts are kept; the words are deleted once read/)).toBeTruthy();
    expect(screen.getByText(/A password you type into a prompt is sent/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Turn off" }));
    expect(await screen.findByText("Reading your sessions: off")).toBeTruthy();
    expect(sent).toEqual([{ csrf: session.csrf, body: { on: false } }]);
    expect(screen.getByText(/Nothing you type or your agent answers is kept or read/)).toBeTruthy();
    expect(await violations()).toEqual([]);
  });

  it("shows no switch where the edition has none", async () => {
    open("/activity");
    expect(await screen.findByRole("heading", { name: "Activity" })).toBeTruthy();
    expect(screen.queryByText(/Reading your sessions/)).toBeNull();
  });
});
