// @vitest-environment jsdom
/** A change pressed on a page whose sign-in ended (the server restarted): said where it was pressed, with what was typed kept. */
import { API_CSRF_HEADER, API_PERSON_HEADER } from "@uketsugi/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { CLAIM, handedOff, retries, retriesDetail, session, unauthorized } from "./fixtures.ts";
import { answer, api, mockApi, open, typeCorrection } from "./support.ts";

/** What the server says to a change from a page whose sign-in has been replaced since it was read. */
const staleSession = {
  error: {
    code: "forbidden",
    what: "This page was opened for a sign-in that has changed since.",
    meaning: "Nothing was changed.",
    next: "Reload the page.",
    retry: false,
  },
};

describe("a change refused because the sign-in has ended", () => {
  mockApi();

  it("is said under the form it was pressed in, keeps what was typed, and the same press works after signing in elsewhere", async () => {
    const sent: unknown[] = [];
    let signedInAgain = false;
    api.use(
      http.post(`*/api/facts/${retries.id}/correct`, async ({ request }) => {
        // Until somebody signs in again the server knows no session; after, it knows the page's value is old.
        if (request.headers.get(API_CSRF_HEADER) === session.csrf) {
          return HttpResponse.json(signedInAgain ? staleSession : unauthorized, {
            status: signedInAgain ? 403 : 401,
          });
        }
        sent.push(request.headers.get(API_CSRF_HEADER), await request.json());
        return HttpResponse.json({ id: retries.id, changed: true });
      }),
    );
    const user = await typeCorrection(retries.id, "Webhooks retry three times");
    // The server was restarted while the page stayed open.
    api.use(
      answer("/api/session", unauthorized, 401),
      answer("/api/facts", unauthorized, 401),
      answer(`/api/facts/${retries.id}`, unauthorized, 401),
    );
    await user.click(screen.getByRole("button", { name: "Save the correction" }));

    const drawer = within(screen.getByRole("dialog", { name: "Fact" }));
    const alert = await drawer.findByRole("alert");
    expect(
      within(alert).getByText("Your sign-in has ended, so this change was not made."),
    ).toBeTruthy();
    expect(
      within(alert).getByText(
        /Nothing was changed, and what you typed is still here\. A restart of the server/,
      ),
    ).toBeTruthy();
    expect(within(alert).getByText(/`ukt ui`.*this page can stay open/)).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Sign in to Uketsugi" })).toBeNull();
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Claim" }).value).toBe(
      "Webhooks retry three times",
    );
    expect(sent).toEqual([]);

    // Signed in again in another tab: a new sign-in, a new value.
    signedInAgain = true;
    api.use(
      answer("/api/session", { ...session, csrf: "csrf-new" }),
      answer("/api/facts", { facts: [retries], next: null }),
      answer(`/api/facts/${retries.id}`, retriesDetail),
    );
    await user.click(screen.getByRole("button", { name: "Save the correction" }));
    await within(screen.getByRole("dialog", { name: "Fact" })).findByText(/Correct…|Webhooks/);
    expect(sent).toEqual([
      "csrf-new",
      { claim: "Webhooks retry three times", detail: retries.detail },
    ]);
  });

  it("is said in the dialog of a change that asks first, which stays open", async () => {
    api.use(
      http.post(`*/api/tasks/${handedOff.id}/close`, () =>
        HttpResponse.json(unauthorized, { status: 401 }),
      ),
    );
    const user = open(`/tasks?task=${handedOff.id}`);
    await user.click(await screen.findByRole("button", { name: "Close task…" }));
    api.use(answer("/api/session", unauthorized, 401));
    await user.click(await screen.findByRole("button", { name: "Close the task" }));

    const dialog = within(await screen.findByRole("alertdialog"));
    expect(
      await dialog.findByText("Your sign-in has ended, so this change was not made."),
    ).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Sign in to Uketsugi" })).toBeNull();
  });

  /**
   * A server that knows who is signed in in this browser: a request from a page for somebody else
   * is refused as the real one refuses it, before anything else answers it.
   */
  function signedInAs(who: { id: string; person: string | null; csrf: string }) {
    const reached: string[] = [];
    api.use(
      answer("/api/session", { ...session, ...who }),
      http.all("*/api/*", ({ request }) => {
        const page = request.headers.get(API_PERSON_HEADER);
        if (page === null || page === who.id) {
          reached.push(`${request.method} ${new URL(request.url).pathname}`);
          return undefined;
        }
        return HttpResponse.json(
          {
            error: {
              code: "conflict",
              what: "Somebody else is signed in in this browser.",
              meaning: "Nothing was done or read.",
              next: "Reload.",
              retry: false,
              details: { other_person: true, name: who.person },
            },
          },
          { status: 409 },
        );
      }),
    );
    return reached;
  }
  const ELI = { id: "eli-id", person: "Eli", csrf: "csrf-eli" };
  const NOTE = /is signed in in this browser now/;

  it("says with every request but the session's whose page it is", async () => {
    const reached = signedInAs({ ...ELI, id: session.id, person: "Dana", csrf: session.csrf });
    const sent: (string | null)[] = [];
    api.use(
      http.all("*/api/*", ({ request }) => {
        sent.push(`${new URL(request.url).pathname}=${request.headers.get(API_PERSON_HEADER)}`);
        return undefined;
      }),
    );
    open("/facts");
    await screen.findByText(CLAIM);
    expect(sent).toContain(`/api/facts=${session.id}`);
    expect(sent).toContain("/api/session=null");
    expect(reached.length).toBeGreaterThan(0);
  });

  it.each([
    ["two people who have no name", { person: null }, { person: null }],
    ["two people of one name", { person: "Dana" }, { person: "Dana" }],
  ])("refuses a press that is for one of %s and the other's sign-in", async (_, was, now) => {
    api.use(answer("/api/session", { ...session, ...was }));
    const user = open(`/facts?fact=${retries.id}`);
    await user.click(await screen.findByRole("button", { name: "Redact…" }));
    const reached = signedInAs({ ...ELI, ...now });
    await user.click(await screen.findByRole("button", { name: "Redact the fact" }));
    const dialog = within(await screen.findByRole("alertdialog"));
    expect(await dialog.findByText("Nothing was changed.")).toBeTruthy();
    expect(await screen.findByText(NOTE)).toBeTruthy();
    expect(reached.filter((line) => line.startsWith("POST"))).toEqual([]);
  });

  it("holds a page by the refusal of a read it makes by itself, keeps what is on it, and asks nothing more as the other", async () => {
    vi.useFakeTimers({
      toFake: ["setTimeout", "setInterval", "clearTimeout", "clearInterval"],
      shouldAdvanceTime: true,
    });
    open("/tasks");
    await screen.findByRole("heading", { name: "Tasks" });
    const rows = screen.getAllByRole("row").length;
    const reached = signedInAs(ELI);

    // Nobody shows the window: the page's own periodic read of the tasks is what meets the other.
    await vi.advanceTimersByTimeAsync(31_000);

    const note = (await screen.findByText(NOTE)).closest("p") as HTMLElement;
    expect(note.textContent).toContain("Eli is signed in in this browser now.");
    expect(note.textContent).toContain("This page is still Dana’s and stands still.");
    expect(within(screen.getByRole("banner")).getByText("Dana")).toBeTruthy();
    expect(screen.getAllByRole("row")).toHaveLength(rows);
    expect(screen.queryByText("Nothing was changed.")).toBeNull();
    expect(reached.filter((line) => /tasks/.test(line))).toEqual([]);
    vi.useRealTimers();
  });

  it("keeps what was typed when a press is refused, and goes on by itself when the first person is back", async () => {
    const user = await typeCorrection(retries.id, "Webhooks retry three times");
    signedInAs(ELI);
    await user.click(screen.getByRole("button", { name: "Save the correction" }));
    const drawer = within(screen.getByRole("dialog", { name: "Fact" }));
    expect(await drawer.findByText("Nothing was changed.")).toBeTruthy();
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Claim" }).value).toBe(
      "Webhooks retry three times",
    );

    // The first person signs in again in another tab: the page goes on, with their new value.
    const reached = signedInAs({ id: session.id, person: "Dana", csrf: "csrf-back" });
    await waitFor(() => expect(screen.queryByText(NOTE)).toBeNull(), { timeout: 6000 });
    await user.click(screen.getByRole("button", { name: "Save the correction" }));
    await waitFor(() => expect(reached).toContain(`POST /api/facts/${retries.id}/correct`));
  });

  it("goes on to the signed-out page when the other person signs out while it is held", async () => {
    open("/facts");
    await screen.findByText(CLAIM);
    signedInAs(ELI);
    window.dispatchEvent(new Event("visibilitychange"));
    await screen.findByText(NOTE);

    api.use(answer("/api/session", unauthorized, 401), answer("/api/facts", unauthorized, 401));

    expect(
      await screen.findByRole("heading", { name: "You are signed out" }, { timeout: 6000 }),
    ).toBeTruthy();
  });
});
