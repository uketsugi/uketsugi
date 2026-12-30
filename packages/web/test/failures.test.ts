// @vitest-environment jsdom
import { API_REQUEST_SCHEMAS } from "@uketsugi/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CLAIM,
  capabilities,
  connect,
  handedOff,
  idempotency,
  projects,
  retries,
  retriesDetail,
  session,
  tasks,
  TASK,
  unauthorized,
  unavailable,
} from "./fixtures.ts";
import { activity } from "./activity-fixtures.ts";
import { answer, api, mockApi, open } from "./support.ts";

/** An answer that is held back until the test lets it go. */
function held() {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { gate, release };
}

const NOT_MADE = "a change was not made";

describe("What the dashboard shows when something is slow or fails", () => {
  mockApi();
  afterEach(() => vi.useRealTimers());

  describe("who is signed in", () => {
    it("never shows the first person's facts to the next person who signs in, while the next person's are on their way", async () => {
      const second = held();
      let signedInAgain = false;
      api.use(
        http.get("*/api/facts", async () => {
          if (signedInAgain) {
            await second.gate;
            return HttpResponse.json({ facts: [idempotency], next: null });
          }
          return HttpResponse.json({ facts: [retries], next: null });
        }),
        http.delete("*/api/session", () => {
          api.use(answer("/api/session", unauthorized, 401));
          return new HttpResponse(null, { status: 204 });
        }),
        http.post("*/sign-in", () => {
          signedInAgain = true;
          api.use(answer("/api/session", { ...session, person: "Eli" }));
          return new HttpResponse(null, { status: 204 });
        }),
      );
      const user = open("/facts");
      expect(await screen.findByText(CLAIM)).toBeTruthy();
      await user.click(screen.getByRole("button", { name: "Sign out" }));
      await user.type(await screen.findByLabelText("Your dashboard key"), "ukp_eli");
      await user.click(screen.getByRole("button", { name: "Sign in" }));
      expect(await screen.findByRole("heading", { name: "Facts", level: 1 })).toBeTruthy();
      expect(screen.queryByText(CLAIM)).toBeNull();
      second.release();
      expect(await screen.findByText(String(idempotency.claim))).toBeTruthy();
      expect(screen.queryByText(CLAIM)).toBeNull();
    });
  });

  describe("the Projects page", () => {
    it("says neither that nobody else is here nor that a project is private until the answer is in", async () => {
      const answered = held();
      api.use(
        http.get("*/api/projects", async () => {
          await answered.gate;
          return HttpResponse.json(projects);
        }),
      );
      open("/projects");
      expect(await screen.findByText(/Loading your projects/)).toBeTruthy();
      expect(screen.queryByText(/You are the only person here/)).toBeNull();
      expect(screen.queryByText(/A project is private until you share it/)).toBeNull();
      answered.release();
      expect(await screen.findByText(/A project is private until you share it/)).toBeTruthy();
    });

    it("says neither while the server cannot be reached", async () => {
      api.use(answer("/api/projects", unavailable, 503));
      open("/projects");
      expect(await screen.findByText(unavailable.error.what)).toBeTruthy();
      expect(screen.queryByText(/You are the only person here/)).toBeNull();
    });
  });

  describe("a failed read", () => {
    it("keeps the facts already shown when the next page cannot be read, and says so beside them", async () => {
      api.use(
        http.get("*/api/facts", ({ request }) =>
          new URL(request.url).searchParams.get("cursor") === "page-2"
            ? HttpResponse.json(unavailable, { status: 503 })
            : HttpResponse.json({ facts: [retries], next: "page-2" }),
        ),
      );
      const user = open("/facts");
      await user.click(await screen.findByRole("button", { name: "Show more" }));
      expect(await screen.findByRole("alert")).toBeTruthy();
      expect(screen.getByText(unavailable.error.what)).toBeTruthy();
      expect(screen.getByText(CLAIM)).toBeTruthy();
    });

    it("keeps the tasks already shown when the list cannot be read again", async () => {
      let failing = false;
      api.use(
        http.get("*/api/tasks", () =>
          failing
            ? HttpResponse.json(unavailable, { status: 503 })
            : HttpResponse.json({ tasks: [handedOff], matched: 1 }),
        ),
      );
      open("/tasks");
      expect(await screen.findByText(TASK)).toBeTruthy();
      failing = true;
      window.dispatchEvent(new Event("visibilitychange"));
      expect(await screen.findByRole("alert")).toBeTruthy();
      expect(screen.getByText(TASK)).toBeTruthy();
    });

    it("shows no fact in the drawer once the server says the fact is gone", async () => {
      api.use(
        answer(`/api/facts/${retries.id}`, { ...retriesDetail, fact: retries }),
        // The list is one with no fact in it, so that the drawer is the only place for the claim.
        answer("/api/facts", { facts: [], next: null }),
      );
      open(`/facts?fact=${retries.id}`);
      const drawer = await screen.findByRole("dialog", { name: "Fact" });
      expect(await within(drawer).findByText(CLAIM)).toBeTruthy();
      api.use(
        answer(
          `/api/facts/${retries.id}`,
          {
            error: { ...unavailable.error, code: "not_found", what: "That fact is gone." },
          },
          404,
        ),
      );
      window.dispatchEvent(new Event("visibilitychange"));
      expect(await within(drawer).findByText("That fact is gone.")).toBeTruthy();
      expect(within(drawer).queryByText(CLAIM)).toBeNull();
    });

    it("does not say a change was not made when only something was read", async () => {
      api.use(http.get("*/api/facts", () => HttpResponse.error()));
      open("/facts");
      expect(await screen.findByText("The server could not be reached.")).toBeTruthy();
      expect(document.body.textContent).not.toContain(NOT_MADE);
    });

    it("gives up on a read after thirty seconds and says the server could not be reached", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
      api.use(
        http.get("*/api/facts", async () => {
          await new Promise(() => undefined);
          return HttpResponse.json({ facts: [], next: null });
        }),
      );
      open("/facts");
      expect(await screen.findByText(/Loading facts/)).toBeTruthy();
      await vi.advanceTimersByTimeAsync(31_000);
      expect(await screen.findByText("The server could not be reached.")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    });
  });

  describe("the Copy button", () => {
    const url = connect.mcp_url;
    /** Presses the button with `clipboard` as the browser's, set after the keyboard's own stand-in is. */
    const copyUrl = async (clipboard: unknown) => {
      const user = open("/connect");
      const button = await screen.findByRole("button", { name: "Copy the server URL" });
      Object.defineProperty(navigator, "clipboard", { value: clipboard, configurable: true });
      await user.click(button);
    };

    it("says so, and selects the text, where the browser has no clipboard", async () => {
      await copyUrl(undefined);
      expect((await screen.findByRole("button", { name: "Copy the server URL" })).textContent).toBe(
        "Copy by hand",
      );
      expect(window.getSelection()?.toString()).toBe(url);
    });

    it("says so, and selects the text, where the browser refuses the copy", async () => {
      await copyUrl({ writeText: () => Promise.reject(new Error("not allowed")) });
      await waitFor(() =>
        expect(screen.getByRole("button", { name: "Copy the server URL" }).textContent).toBe(
          "Copy by hand",
        ),
      );
      expect(window.getSelection()?.toString()).toBe(url);
    });
  });

  describe("Activity with no agent", () => {
    it.each([
      [30, "No agent of yours has made a call in the last 30 days"],
      [1, "No agent of yours has made a call in the last day"],
    ])("names the %s days it was asked for", async (days, sentence) => {
      api.use(answer("/api/activity", { ...activity, clients: [], recent: [] }));
      open(`/activity?days=${days}`);
      expect(await screen.findByText(sentence)).toBeTruthy();
    });
  });

  describe("Tasks", () => {
    const OTHER = "me/q4-expenses";

    it("shows none of the first project's tasks under the second's heading while its answer is on the way", async () => {
      const answered = held();
      api.use(
        http.get("*/api/tasks", async ({ request }) => {
          if (new URL(request.url).searchParams.get("project") === OTHER) {
            await answered.gate;
            return HttpResponse.json({ tasks: [], matched: 0 });
          }
          return HttpResponse.json(tasks);
        }),
      );
      const user = open("/tasks");
      const all = within(await screen.findByRole("navigation", { name: "Projects" }));
      expect(await screen.findByText(TASK)).toBeTruthy();
      await user.click(await all.findByRole("link", { name: "Q4 expenses me/q4-expenses" }));
      expect(await screen.findByRole("heading", { name: OTHER, level: 2 })).toBeTruthy();
      expect(screen.queryByText(TASK)).toBeNull();
      answered.release();
      expect(await screen.findByText(/No task is waiting or under way/)).toBeTruthy();
    });

    it("asks for a first page again when the project changes, not for as many as the last one had", async () => {
      const asked: Record<string, string>[] = [];
      api.use(
        http.get("*/api/tasks", ({ request }) => {
          asked.push(Object.fromEntries(new URL(request.url).searchParams));
          return HttpResponse.json({ ...tasks, matched: 250 });
        }),
      );
      const user = open("/tasks");
      await user.click(await screen.findByRole("button", { name: "Show more" }));
      await waitFor(() => expect(asked.at(-1)?.["limit"]).toBe("200"));
      const all = within(screen.getByRole("navigation", { name: "Projects" }));
      await user.click(await all.findByRole("link", { name: "Q4 expenses me/q4-expenses" }));
      await waitFor(() => expect(asked.at(-1)).toEqual({ project: OTHER, limit: "100" }));
    });
  });

  describe("the limits the contract states for a name", () => {
    const limit = (request: keyof typeof API_REQUEST_SCHEMAS) =>
      (
        API_REQUEST_SCHEMAS[request].properties as {
          name: { maxLength: number };
        }
      ).name.maxLength;

    it("are the ones of the inputs for a group's name and for a person's own", async () => {
      api.use(
        answer("/api/capabilities", {
          ...capabilities,
          dashboard: { ...capabilities.dashboard, key_form: false },
        }),
        answer("/api/groups", {
          groups: [{ name: "everyone", mine: true, members: [] }],
          people: [],
          administrator: true,
          you: "0197a000-0000-7000-8000-000000000001",
        }),
      );
      open("/groups");
      const group = await screen.findByLabelText("Make a group");
      expect((group as HTMLInputElement).maxLength).toBe(limit("GroupNamed"));
      const yours = await screen.findByLabelText("Your name");
      expect((yours as HTMLInputElement).maxLength).toBe(limit("PersonName"));
    });
  });
});
