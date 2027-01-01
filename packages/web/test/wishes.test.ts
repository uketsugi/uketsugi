// @vitest-environment jsdom
import { API_CSRF_HEADER, type FactDetail } from "@uketsugi/contracts";
import { screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { retries, retriesDetail } from "./fixtures.ts";
import { answer, api, mockApi, open, violations } from "./support.ts";

const SAID = "I like answers short, in plain bullet points";
const detail = (on: boolean): FactDetail => ({ ...retriesDetail, wish: { on } });

describe("what every session of the person is told", () => {
  mockApi();

  it("a switch on the fact sends the person's choice with the CSRF value, and says what it does", async () => {
    const sent: unknown[] = [];
    api.use(
      answer(`/api/facts/${retries.id}`, detail(false)),
      answer("/api/wishes", { wishes: [], told_by: ["Claude Code", "Grok"] }),
      http.post(`*/api/facts/${retries.id}/wish`, async ({ request }) => {
        sent.push(request.headers.get(API_CSRF_HEADER) === null, await request.json());
        api.use(answer(`/api/facts/${retries.id}`, detail(true)));
        return HttpResponse.json({ id: retries.id, wished: true });
      }),
    );
    const user = open(`/facts?fact=${retries.id}`);
    const toggle = await screen.findByRole("switch", { name: /Tell every session of mine this/ });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(
      await screen.findByText(/Told to Claude Code and Grok\. Other agents, Codex among them/),
    ).toBeTruthy();
    await user.click(toggle);
    await screen.findByText(/Every session of yours is told these words when it starts/);
    expect(sent).toEqual([false, { on: true }]);
    expect(
      (await screen.findByRole("switch", { name: /Tell every session/ })).getAttribute(
        "aria-checked",
      ),
    ).toBe("true");
    expect(await violations()).toEqual([]);
  });

  it("a fact that is not the person's word alone has no switch", async () => {
    open(`/facts?fact=${retries.id}`);
    await screen.findByText(retries.claim ?? "");
    expect(screen.queryByRole("switch")).toBeNull();
  });

  it("the list holds what is on and takes each back", async () => {
    const sent: unknown[] = [];
    api.use(
      answer("/api/wishes", {
        told_by: ["Claude Code", "Grok"],
        wishes: [{ id: retries.id, claim: SAID, project: retries.project, at: retries.updated_at }],
      }),
      http.post(`*/api/facts/${retries.id}/wish`, async ({ request }) => {
        sent.push(await request.json());
        api.use(answer("/api/wishes", { wishes: [], told_by: ["Claude Code", "Grok"] }));
        return HttpResponse.json({ id: retries.id, wished: false });
      }),
    );
    const user = open("/facts");
    expect(await screen.findByText(SAID)).toBeTruthy();
    expect(
      screen.getByText(/Told to Claude Code and Grok\. Other agents, Codex among them/),
    ).toBeTruthy();
    await user.click(screen.getByRole("button", { name: `Stop telling every session: ${SAID}` }));
    await waitFor(() => expect(screen.queryByText(SAID)).toBeNull());
    expect(sent).toEqual([{ on: false }]);
    expect(await violations()).toEqual([]);
  });
});
