// @vitest-environment jsdom
import { API_CSRF_HEADER, TURN_OFF, TURN_SENT } from "@uketsugi/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { CLAIM, idempotency, retries, rulings, session } from "./fixtures.ts";
import { activity, readByModel } from "./activity-fixtures.ts";
import { answer, api, mockApi, open, violations } from "./support.ts";

/** The cells of each body row of a table, as text. */
function rows(table: HTMLElement): (string | null)[][] {
  return within(table)
    .getAllByRole("row")
    .slice(1)
    .map((row) =>
      within(row)
        .getAllByRole("cell")
        .map((cell) => cell.textContent),
    );
}

const clients = () => screen.findByRole("table", { name: /^Sessions by client since / });
const recent = () => screen.findByRole("table", { name: "Recent rulings, newest first" });

/** The "N units ago" a cell says, which the test cannot know by the clock. */
const ago = (cell: string | null | undefined) =>
  /Failed or refused (.+ ago): /.exec(cell ?? "")?.[1] ?? "no time";

describe("Activity", () => {
  mockApi();

  it("counts, per client and version, the sessions that searched, published and were refused", async () => {
    open("/activity");
    const table = await clients();
    const headers = within(table).getAllByRole("columnheader");
    expect(headers.map((header) => header.textContent)).toEqual([
      "Client",
      "Version",
      "Sessions",
      "Searched",
      "Published",
      "Refused for a missing project",
    ]);
    expect(rows(table)).toEqual([
      ["claude-code", "2.1.0", "12", "9", "7", "1"],
      ["antigravity", "not sent", "30", "28", "25", "0"],
    ]);
    await recent();
    expect(await violations()).toEqual([]);
  });

  it("says how many of the days' sessions the list of read ones covers, and asks for more of them", async () => {
    const asked: (string | null)[] = [];
    api.use(
      http.get("*/api/activity", ({ request }) => {
        asked.push(new URL(request.url).searchParams.get("limit"));
        return HttpResponse.json({
          ...activity,
          recent: Array.from({ length: 20 }, () => readByModel),
          recent_total: 45,
        });
      }),
    );
    const user = open("/activity");
    // The list is chosen from 45 sessions, 3 more than the clients count (older ones whose reading waits); twenty are listed.
    expect(await screen.findByText("The newest 20 of these 45 sessions.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Show 20 more" }));
    await waitFor(() => expect(asked).toContain("40"));
  });

  it("says that older sessions are unread and how many, whatever the newest twenty are, and offers more only when no read one is listed", async () => {
    const plain = { ...readByModel, digest: null };
    api.use(
      answer("/api/activity", {
        ...activity,
        recent: Array.from({ length: 20 }, () => plain),
        recent_total: 45,
        waiting_not_listed: 3,
      }),
    );
    const user = open("/activity");
    expect(
      await screen.findByText(
        "3 older sessions are not in the list: their reading by a language model waits or failed.",
      ),
    ).toBeTruthy();
    // No read session is listed, so the card of read ones is not drawn and this one holds the button.
    expect(screen.queryByText(/The newest 20 of these/)).toBeNull();
    expect(screen.getAllByRole("button", { name: "Show 20 more" })).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Show 20 more" }));
  });

  it("offers more sessions while the list holds fewer than there are, and not when it holds all", async () => {
    const fewer = { ...activity, recent: [readByModel], recent_total: 1, waiting_not_listed: 0 };
    // The clients count more sessions than the list is chosen from: that is no reason for a button.
    api.use(answer("/api/activity", fewer));
    open("/activity");
    await screen.findByRole("table", { name: "Your recent sessions a language model read" });
    expect(screen.queryByRole("button", { name: "Show 20 more" })).toBeNull();
    expect(screen.queryByText(/older sessions? (is|are) not in the list/)).toBeNull();
  });

  it("sorts by a column from the keyboard and says which way", async () => {
    const user = open("/activity");
    const table = await clients();
    const header = within(table).getByRole("columnheader", { name: "Sessions" });
    within(header).getByRole("button").focus();
    await user.keyboard("{Enter}");
    expect(header.getAttribute("aria-sort")).toBe("descending");
    expect(rows(table).map((cells) => cells[0])).toEqual(["antigravity", "claude-code"]);
    await user.keyboard("{Enter}");
    expect(header.getAttribute("aria-sort")).toBe("ascending");
    expect(rows(table).map((cells) => cells[0])).toEqual(["claude-code", "antigravity"]);
  });

  it("reads another period when one is chosen, and marks it", async () => {
    const asked: (string | null)[] = [];
    api.use(
      http.get("*/api/activity", ({ request }) => {
        asked.push(new URL(request.url).searchParams.get("days"));
        return HttpResponse.json(activity);
      }),
    );
    const user = open("/activity");
    const periods = within(await screen.findByRole("navigation", { name: "Period" }));
    expect(periods.getByRole("link", { current: "page" }).textContent).toBe("7 days");
    await user.click(periods.getByRole("link", { name: "30 days" }));
    await waitFor(() => expect(asked).toEqual(["7", "30"]));
    expect(periods.getByRole("link", { current: "page" }).textContent).toBe("30 days");
  });

  it("with no session and no ruling yet, says so and offers Connect", async () => {
    api.use(
      answer("/api/activity", { ...activity, clients: [], recent: [], recent_total: 0 }),
      answer("/api/rulings", { rulings: [] }),
    );
    const user = open("/activity");
    expect(
      await screen.findByText("No agent of yours has made a call in the last 7 days"),
    ).toBeTruthy();
    expect(await screen.findByText("No ruling has been made yet")).toBeTruthy();
    await user.click(screen.getByRole("link", { name: "Connect an agent" }));
    expect(await screen.findByRole("heading", { name: "Connect an agent" })).toBeTruthy();
  });

  it("with only older sessions whose reading waits, lists them and does not say that nothing is there", async () => {
    const waiting = {
      ...readByModel,
      digest: { ...readByModel.digest!, at: null, waiting: "Waiting: a limit is used up" },
    };
    api.use(
      answer("/api/activity", { ...activity, clients: [], recent: [waiting], recent_total: 1 }),
      answer("/api/rulings", { rulings: [] }),
    );
    open("/activity");
    expect(await screen.findByText(/The sessions below are older ones whose reading/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Connect an agent" })).toBeNull();
    expect(
      await screen.findByRole("table", { name: "Your recent sessions a language model read" }),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Show 20 more" })).toBeNull();
  });

  it("says nothing of a language model where none read a session", async () => {
    open("/activity");
    await clients();
    await recent();
    expect(screen.queryByRole("region", { name: "Sessions a language model read" })).toBeNull();
  });

  it("lists the sessions a language model read, with what each reading cost", async () => {
    api.use(
      answer("/api/activity", {
        ...activity,
        recent: [...activity.recent, readByModel],
        recent_total: 2,
      }),
    );
    open("/activity");
    const table = await screen.findByRole("table", {
      name: "Your recent sessions a language model read",
    });
    const [cells = []] = rows(table);
    expect(rows(table)).toHaveLength(1);
    expect([...cells.slice(0, 3), ...cells.slice(4)]).toEqual([
      "s-41ab",
      "claude-code",
      readByModel.project,
      "4210",
      "380",
      "",
    ]);
    expect(cells[3]).toMatch(/ ago$/);
    // What is sent of every turn, for each harness that sends it, and how to turn it off, in the one set of words.
    expect(screen.getByText(new RegExp(TURN_SENT.slice(0, 60)))).toBeTruthy();
    expect(document.body.textContent).toContain(TURN_OFF);
    expect(await violations()).toEqual([]);
  });

  it("shows a note's bold words and code as such, and nothing of the marks", async () => {
    const note = {
      text: "Left off at **the retry job**: run `pnpm test` next.",
      final: false,
      at: "2026-11-13T11:00:00Z",
    };
    api.use(answer("/api/notes", { notes: [{ ...readByModel, note }], total: 1, turns: 0 }));
    open("/activity");
    expect((await screen.findByText("the retry job")).tagName).toBe("STRONG");
    expect(screen.getByText("pnpm test").tagName).toBe("CODE");
    expect(screen.queryByText(/\*\*/)).toBeNull();
  });

  it("says why a reading waits where the provider failed or refused the call", async () => {
    const reason = "the provider refused the call (status 401): the key was refused";
    const failed = {
      ...readByModel,
      digest: {
        at: null,
        input_tokens: 0,
        output_tokens: 0,
        failure: { at: "2026-11-13T10:41:00Z", reason },
      },
    };
    api.use(
      answer("/api/activity", {
        ...activity,
        recent: [...activity.recent, failed],
        recent_total: 2,
      }),
    );
    open("/activity");
    const table = await screen.findByRole("table", {
      name: "Your recent sessions a language model read",
    });
    const [cells = []] = rows(table);
    expect(cells[3]).toBe("not yet");
    expect(cells[6]).toBe(`Failed or refused ${ago(cells[6])}: ${reason}`);
    expect(await violations()).toEqual([]);
  });

  it("shows each ruling with who decided and why, and a revert only where one is possible", async () => {
    open("/activity");
    expect(rows(await recent()).map((cells) => cells.slice(0, 4).concat(cells[5] ?? ""))).toEqual([
      ["merge duplicate", idempotency.id, "consolidate · rules", "same claim", "Revert"],
      ["redact", retries.id, "Dana", "person asked", ""],
    ]);
    expect(screen.getAllByRole("button", { name: /^Revert / })).toHaveLength(1);
  });

  it("names a ruling's fact by its id, which opens the fact from the keyboard", async () => {
    const user = open("/activity");
    within(await recent())
      .getByRole("link", { name: retries.id })
      .focus();
    await user.keyboard("{Enter}");
    const drawer = within(await screen.findByRole("dialog", { name: "Fact" }));
    expect(await drawer.findByText(CLAIM)).toBeTruthy();
  });

  it("reverts a ruling from the keyboard with the CSRF value, and shows it reverted", async () => {
    const sent: (string | null)[] = [];
    const [merge, redact] = rulings.rulings;
    api.use(
      http.post("*/api/rulings/r-merge/revert", ({ request }) => {
        sent.push(request.headers.get(API_CSRF_HEADER));
        const undone = { ...merge, reverted_by: "r-revert", revertible: false };
        api.use(answer("/api/rulings", { rulings: [undone, redact] }));
        return HttpResponse.json({ id: "r-merge", reverted: true });
      }),
    );
    const user = open("/activity");
    const name = `Revert merge duplicate of fact ${idempotency.id}`;
    (await screen.findByRole("button", { name })).focus();
    await user.keyboard("{Enter}");
    expect(await screen.findByText("The ruling was reverted.")).toBeTruthy();
    expect(sent).toEqual([session.csrf]);
    const reverted = await within(await recent()).findByText("reverted");
    expect(reverted.querySelector("svg[aria-hidden]")).not.toBeNull();
    expect(screen.queryByRole("button", { name })).toBeNull();
    expect(await violations()).toEqual([]);
  });
});
