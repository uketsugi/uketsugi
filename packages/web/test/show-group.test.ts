// @vitest-environment jsdom
import { API_CSRF_HEADER, type FactsShown, type ShowableList } from "@uketsugi/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { session } from "./fixtures.ts";
import { answer, api, mockApi, open, violations } from "./support.ts";

const REASON = "my mother is in chemotherapy, so Tuesdays are hers";
const QUOTE = `We keep Tuesdays free, ${REASON}, and the rest is flexible`;
const PROJECT = "github.com/acme/flat";

const item = (id: string, claim: string, changes: Partial<ShowableList["facts"][number]> = {}) =>
  ({
    id,
    because: "no_source",
    look_first: false,
    showing: {
      state: "offer",
      kind: "fact",
      group: "the flat",
      token: `token-${id}`,
      said: {
        claim,
        detail: null,
        question: null,
        citations: [
          {
            ref: "Ann",
            kind: "person",
            class: "testimony",
            reason: "a person said so",
            quote: QUOTE,
          },
        ],
      },
      merged: [],
      released: [],
      words: "withheld",
    },
    ...changes,
  }) satisfies ShowableList["facts"][number];

const phone = item("phone", "Call the plumber on +1 415 555 2671", {
  look_first: true,
  showing: {
    ...item("phone", "").showing,
    said: { ...item("phone", "Call the plumber on +1 415 555 2671").showing.said },
    holds_contact: true,
  },
});
const list: ShowableList = {
  group: "the flat",
  facts: [item("a", "Tuesdays are kept free"), item("b", "The bins go out on Thursday"), phone],
};

/** Serves the list and records what the page sends to show. */
function serve(answered: () => FactsShown = () => ({ shown: [], not_shown: [] })) {
  const sent: unknown[] = [];
  api.use(
    answer("/api/facts/showable", list),
    http.post("*/api/facts/show", async ({ request }) => {
      sent.push(request.headers.get(API_CSRF_HEADER), await request.json());
      return HttpResponse.json(answered());
    }),
  );
  return sent;
}

describe("the page that shows what is the person's", () => {
  mockApi();

  it("lists each thing with the exact words it would show, and marks what needs a look", async () => {
    serve();
    open(`/show?project=${PROJECT}`);
    expect((await screen.findAllByText("Tuesdays are kept free")).length).toBeGreaterThan(0);
    expect(screen.getAllByText(new RegExp(REASON)).length).toBeGreaterThan(0);
    expect(screen.getByText(/Holds a phone number or an e-mail address/)).toBeTruthy();
    expect(await violations()).toEqual([]);
  });

  it("chooses all that need no second look and leaves the one with a number out, then shows them after asking", async () => {
    const sent = serve(() => ({
      shown: [
        { id: "a", shown: "fact" },
        { id: "b", shown: "fact" },
      ],
      not_shown: [],
    }));
    const user = open(`/show?project=${PROJECT}`);
    await user.click(await screen.findByRole("button", { name: "Choose all (2)" }));
    expect(
      screen.getByRole<HTMLInputElement>("checkbox", { name: /Call the plumber/ }).checked,
    ).toBe(false);
    await user.click(
      await screen.findByRole("button", { name: "Show 2 to everyone in the flat…" }),
    );
    const dialog = within(await screen.findByRole("alertdialog"));
    expect(sent).toEqual([]);
    // Nobody looked at the words: none goes out, and the last step says so and shows none.
    expect(dialog.getByText("None of your own words goes out.")).toBeTruthy();
    expect(dialog.queryByText(new RegExp(REASON))).toBeNull();
    expect(dialog.getAllByText(/Your words stay yours/)).toHaveLength(2);
    await user.click(dialog.getByRole("button", { name: "Show them" }));
    expect(await screen.findByText("2 things shown.")).toBeTruthy();
    expect(sent).toEqual([
      session.csrf,
      {
        facts: [
          { id: "a", token: "token-a", quotes: [] },
          { id: "b", token: "token-b", quotes: [] },
        ],
      },
    ]);
  });

  it("sends only the quotes the person chose to show, as they chose, and the last step reads them word for word", async () => {
    const sent = serve();
    const user = open(`/show?project=${PROJECT}`);
    const first = within(await screen.findByRole("region", { name: "Tuesdays are kept free" }));
    await user.click(first.getByRole("checkbox", { name: /Tuesdays are kept free/ }));
    await user.click(first.getByRole("radio", { name: "Show my words as I said them" }));
    const second = within(
      await screen.findByRole("region", { name: "The bins go out on Thursday" }),
    );
    await user.click(second.getByRole("checkbox", { name: /The bins go out/ }));
    await user.click(second.getByRole("radio", { name: /Show only part of my words/ }));
    const part = second.getByRole("textbox");
    await user.clear(part);
    await user.type(part, "We keep Tuesdays free");
    await user.click(
      await screen.findByRole("button", { name: "Show 2 to everyone in the flat…" }),
    );
    const dialog = within(await screen.findByRole("alertdialog"));
    expect(
      dialog.getByText(
        /2 of the 2 things carry your own words, exactly as you said them\. The group will read those words/,
      ),
    ).toBeTruthy();
    expect(dialog.getByText(`“${QUOTE}”`)).toBeTruthy();
    expect(dialog.getAllByText("You said, and they will read:")).toHaveLength(2);
    expect(dialog.getAllByRole("listitem")).toHaveLength(2);
    expect(dialog.getByText("“We keep Tuesdays free”")).toBeTruthy();
    expect(dialog.queryByText(/None of your own words/)).toBeNull();
    await user.click(dialog.getByRole("button", { name: "Show them" }));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]).toEqual({
      facts: [
        { id: "a", token: "token-a", quotes: [{ words: 0, citation: 0 }] },
        {
          id: "b",
          token: "token-b",
          quotes: [{ words: 0, citation: 0, quote: "We keep Tuesdays free" }],
        },
      ],
    });
  });

  it("says how many of the things carry the person's words, and lists those first", async () => {
    serve();
    const user = open(`/show?project=${PROJECT}`);
    const first = within(await screen.findByRole("region", { name: "Tuesdays are kept free" }));
    await user.click(first.getByRole("checkbox", { name: /Tuesdays are kept free/ }));
    const second = within(
      await screen.findByRole("region", { name: "The bins go out on Thursday" }),
    );
    await user.click(second.getByRole("checkbox", { name: /The bins go out/ }));
    await user.click(second.getByRole("radio", { name: "Show my words as I said them" }));
    await user.click(
      await screen.findByRole("button", { name: "Show 2 to everyone in the flat…" }),
    );
    const dialog = within(await screen.findByRole("alertdialog"));
    expect(dialog.getByText(/^1 of the 2 things carries your own words/)).toBeTruthy();
    const things = dialog.getAllByRole("listitem");
    expect(things).toHaveLength(2);
    expect(within(things[0] as HTMLElement).getByText("The bins go out on Thursday")).toBeTruthy();
    expect(within(things[1] as HTMLElement).getByText("Tuesdays are kept free")).toBeTruthy();
    expect(within(things[1] as HTMLElement).getByText(/Your words stay yours/)).toBeTruthy();
  });

  it("will not show a part of the words with nothing left in it", async () => {
    serve();
    const user = open(`/show?project=${PROJECT}`);
    const first = within(await screen.findByRole("region", { name: "Tuesdays are kept free" }));
    await user.click(first.getByRole("checkbox", { name: /Tuesdays are kept free/ }));
    await user.click(first.getByRole("radio", { name: /Show only part of my words/ }));
    await user.clear(first.getByRole("textbox"));
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "Show 1 to everyone in the flat…" })
        .disabled,
    ).toBe(true);
    expect(screen.getByText(/none is left/)).toBeTruthy();
  });

  it("says which were not shown and why", async () => {
    serve(() => ({
      shown: [{ id: "b", shown: "fact" }],
      not_shown: [
        { id: "a", what: "This fact changed while you were reading it, so nothing was shown." },
      ],
    }));
    const user = open(`/show?project=${PROJECT}`);
    await user.click(await screen.findByRole("button", { name: "Choose all (2)" }));
    await user.click(
      await screen.findByRole("button", { name: "Show 2 to everyone in the flat…" }),
    );
    await user.click(await screen.findByRole("button", { name: "Show them" }));
    expect(await screen.findByText(/This fact changed while you were reading it/)).toBeTruthy();
    expect(screen.getByText("1 thing shown.")).toBeTruthy();
  });

  it("says so when nothing is waiting", async () => {
    api.use(answer("/api/facts/showable", { group: "the flat", facts: [] }));
    open(`/show?project=${PROJECT}`);
    expect(await screen.findByText(/Nothing of yours is waiting/)).toBeTruthy();
  });

  it("says the default group in words that read once, on the page and in the question", async () => {
    api.use(
      answer("/api/facts/showable", {
        group: "everyone in your organization",
        facts: list.facts.slice(0, 1),
      }),
    );
    const user = open(`/show?project=${PROJECT}`);
    await user.click(await screen.findByRole("checkbox", { name: /Tuesdays are kept free/ }));
    expect(document.body.textContent).not.toContain("everyone in everyone");
    await user.click(
      await screen.findByRole("button", { name: "Show 1 to everyone in your organization…" }),
    );
    const dialog = within(await screen.findByRole("alertdialog"));
    expect(dialog.getByText("Show 1 thing to everyone in your organization?")).toBeTruthy();
    expect(
      dialog.getByText(/^Everyone in your organization will read the 1 thing you chose/),
    ).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/everyone in everyone/i);
  });

  it("keeps the words back from the start, and says that the group will see they were left out and that the person keeps them", async () => {
    serve();
    const user = open(`/show?project=${PROJECT}`);
    const first = within(await screen.findByRole("region", { name: "Tuesdays are kept free" }));
    expect(first.getByRole<HTMLInputElement>("radio", { name: "Keep my words back" }).checked).toBe(
      true,
    );
    expect(
      first.getByText(
        /will not read your words\. It will see that you left them out\. You keep them/,
      ),
    ).toBeTruthy();
    expect(
      first.getByRole("radio", { name: /the rest is taken out of my own copy too/ }),
    ).toBeTruthy();
    await user.click(first.getByRole("radio", { name: "Show my words as I said them" }));
    expect(first.getByText(/read your words exactly as written above/)).toBeTruthy();
  });
});
