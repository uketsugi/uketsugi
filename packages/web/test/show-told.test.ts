// @vitest-environment jsdom
import { API_CSRF_HEADER, type FactDetail, type Showing } from "@uketsugi/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { retries, retriesDetail, session } from "./fixtures.ts";
import { answer, api, mockApi, open, violations } from "./support.ts";

const SAID = "we always use UTC, whatever the dashboards say";
const told = {
  ...retries,
  audience: "private" as "private" | "shared",
  citations: [
    {
      ref: "Ann, Tuesday",
      kind: "person",
      class: "testimony" as const,
      reason: "a person said so",
      quote: SAID,
    },
  ],
};
const offer: Showing = {
  state: "offer",
  kind: "fact",
  group: "everyone in your organization",
  token: "text-one",
  said: {
    claim: retries.claim ?? "",
    detail: retries.detail,
    question: "why is it nightly?",
    citations: told.citations,
  },
  merged: [{ claim: "UTC again", detail: null, question: "why twice?", citations: [] }],
  released: [],
  words: "withheld",
};
const detailOf = (showing: Showing, fact = told): FactDetail => ({
  ...retriesDetail,
  fact,
  showing,
});

describe("showing what the person told their agent", () => {
  mockApi();

  it("asks with everything that would be shown, then sends the text it read and the CSRF value", async () => {
    const sent: unknown[] = [];
    api.use(
      answer(`/api/facts/${retries.id}`, detailOf(offer)),
      http.post(`*/api/facts/${retries.id}/show`, async ({ request }) => {
        sent.push(request.headers.get(API_CSRF_HEADER), await request.json());
        api.use(
          answer(
            `/api/facts/${retries.id}`,
            detailOf({ ...offer, state: "shown" }, { ...told, audience: "shared" }),
          ),
        );
        return HttpResponse.json({ id: retries.id, shown: "fact" });
      }),
    );
    const user = open(`/facts?fact=${retries.id}`);
    await user.click(
      await screen.findByRole("button", {
        name: "Show this fact to everyone in your organization…",
      }),
    );
    const question = within(
      await screen.findByRole("alertdialog", {
        name: "Show this fact to everyone in your organization?",
      }),
    );
    expect(
      question.getByText(
        /Everyone in the group will read this, under your name\. Your own words in it are read only where you choose to show them:/,
      ),
    ).toBeTruthy();
    expect(question.getByText(retries.claim ?? "")).toBeTruthy();
    expect(question.getByText(new RegExp(SAID))).toBeTruthy();
    expect(question.getByText("UTC again")).toBeTruthy();
    // What a colleague reads of a fact includes the question it was recorded to answer.
    expect(question.getByText(/why is it nightly\?/)).toBeTruthy();
    expect(question.getByText(/why twice\?/)).toBeTruthy();
    expect(await violations()).toEqual([]);
    await user.click(question.getByRole("button", { name: "Keep it private" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(sent).toEqual([]);

    await user.click(
      await screen.findByRole("button", {
        name: "Show this fact to everyone in your organization…",
      }),
    );
    await user.click(await screen.findByRole("button", { name: "Show it" }));
    expect(await screen.findByRole("button", { name: "Take it back…" })).toBeTruthy();
    expect(sent).toEqual([session.csrf, { token: "text-one" }]);
  });

  it("says on the fact's page that it holds a phone number or an e-mail address, whatever else holds it back", async () => {
    api.use(answer(`/api/facts/${retries.id}`, detailOf({ ...offer, holds_contact: true })));
    open(`/facts?fact=${retries.id}`);
    expect(
      await screen.findByText(
        /It also holds a phone number or an e-mail address, which goes no further until you show it\./,
      ),
    ).toBeTruthy();
  });

  it("keeps a long question readable: its text scrolls, and the title and both buttons are outside what scrolls", async () => {
    api.use(answer(`/api/facts/${retries.id}`, detailOf(offer)));
    const user = open(`/facts?fact=${retries.id}`);
    await user.click(
      await screen.findByRole("button", {
        name: "Show this fact to everyone in your organization…",
      }),
    );
    const dialog = await screen.findByRole("alertdialog");
    const scrolling = dialog.querySelector<HTMLElement>("[role='region']");
    expect(scrolling?.className).toContain("overflow-y-auto");
    expect(scrolling?.textContent).toContain(SAID);
    expect(within(scrolling as HTMLElement).queryByRole("button", { name: "Show it" })).toBeNull();
    expect(within(dialog).getByRole("button", { name: "Show it" })).toBeTruthy();
    expect(dialog.className).toContain("max-h-");
  });

  it("says nothing was shown when the fact changed meanwhile, and asks again of the new text", async () => {
    api.use(
      answer(`/api/facts/${retries.id}`, detailOf(offer)),
      http.post(`*/api/facts/${retries.id}/show`, () => {
        api.use(
          answer(
            `/api/facts/${retries.id}`,
            detailOf(
              {
                ...offer,
                token: "text-two",
                said: { ...offer.said, claim: "Every time is stored in UTC, always" },
              },
              { ...told, claim: "Every time is stored in UTC, always" },
            ),
          ),
        );
        return HttpResponse.json(
          {
            error: {
              code: "conflict",
              what: "This fact changed while you were reading it, so nothing was shown.",
              meaning: "What you agree to show is the text you read, and it is not the text now.",
              next: "Read it again, then decide.",
            },
          },
          { status: 409 },
        );
      }),
    );
    const user = open(`/facts?fact=${retries.id}`);
    await user.click(
      await screen.findByRole("button", {
        name: "Show this fact to everyone in your organization…",
      }),
    );
    await user.click(await screen.findByRole("button", { name: "Show it" }));
    const question = within(await screen.findByRole("alertdialog"));
    expect(
      await question.findByText(/changed while you were reading it, so nothing was shown/),
    ).toBeTruthy();
    expect(await question.findByText("Every time is stored in UTC, always")).toBeTruthy();
  });

  it("offers a shown fact back, and asks first", async () => {
    const sent: (string | null)[] = [];
    api.use(
      answer(
        `/api/facts/${retries.id}`,
        detailOf({ ...offer, state: "shown" }, { ...told, audience: "shared" }),
      ),
      http.post(`*/api/facts/${retries.id}/take-back`, ({ request }) => {
        sent.push(request.headers.get(API_CSRF_HEADER));
        api.use(answer(`/api/facts/${retries.id}`, detailOf(offer)));
        return HttpResponse.json({ id: retries.id, taken_back: "fact" });
      }),
    );
    const user = open(`/facts?fact=${retries.id}`);
    await user.click(await screen.findByRole("button", { name: "Take it back…" }));
    await user.click(await screen.findByRole("button", { name: "Take it back" }));
    expect(
      await screen.findByRole("button", {
        name: "Show this fact to everyone in your organization…",
      }),
    ).toBeTruthy();
    expect(sent).toEqual([session.csrf]);
  });

  it("offers the words alone when the fact is shared by another source", async () => {
    api.use(
      answer(
        `/api/facts/${retries.id}`,
        detailOf({ ...offer, kind: "words", merged: [] }, { ...told, audience: "shared" }),
      ),
    );
    open(`/facts?fact=${retries.id}`);
    expect(await screen.findByRole("button", { name: "Show my words too…" })).toBeTruthy();
  });

  it("offers the words kept back of a fact already shown, beside the way back, and sends the quote chosen", async () => {
    const sent: unknown[] = [];
    api.use(
      answer(
        `/api/facts/${retries.id}`,
        detailOf({ ...offer, state: "shown", words: "withheld" }, { ...told, audience: "shared" }),
      ),
      http.post(`*/api/facts/${retries.id}/show`, async ({ request }) => {
        sent.push(await request.json());
        return HttpResponse.json({ id: retries.id, shown: "words" });
      }),
    );
    const user = open(`/facts?fact=${retries.id}`);
    expect(await screen.findByRole("button", { name: "Take it back…" })).toBeTruthy();
    expect(screen.getByText(/The group cannot read your own words in it/)).toBeTruthy();
    await user.click(await screen.findByRole("button", { name: "Show the words I kept back…" }));
    const question = within(await screen.findByRole("alertdialog"));
    await user.click(question.getByRole("radio", { name: "Show my words as I said them" }));
    await user.click(question.getByRole("button", { name: "Show it" }));
    await waitFor(() =>
      expect(sent).toEqual([{ token: "text-one", quotes: [{ words: 0, citation: 0 }] }]),
    );
  });

  it("says beside each quote of a fact with several whether the group can read it", async () => {
    const two = {
      ...told,
      audience: "shared" as const,
      citations: ["Monday", "Tuesday"].map((day) => ({
        ref: `Ann, ${day}`,
        kind: "person",
        class: "testimony" as const,
        reason: "a person said so",
        quote: `${day} words`,
      })),
    };
    api.use(
      answer(
        `/api/facts/${retries.id}`,
        detailOf(
          { ...offer, state: "shown", words: "partly", released: [{ words: 0, citation: 1 }] },
          two,
        ),
      ),
    );
    open(`/facts?fact=${retries.id}`);
    expect(
      await screen.findAllByText("Kept back: the group cannot read these words."),
    ).toHaveLength(1);
    expect(screen.getAllByText("The group can read these words.")).toHaveLength(1);
    expect(screen.getByText(/The group can read some of your own words in it/)).toBeTruthy();
  });

  it("offers nothing where the server offers nothing", async () => {
    open(`/facts?fact=${retries.id}`);
    await screen.findByRole("button", { name: "Correct…" });
    expect(screen.queryByRole("button", { name: /Show (this fact|my words)/ })).toBeNull();
  });

  it("says before a project is shared that what was told stays private until it is shown", async () => {
    const user = open("/projects");
    await user.click((await screen.findAllByRole("button", { name: /^Share / }))[0] as HTMLElement);
    expect(
      await screen.findByText(
        /What you told your agents, a file or a document only you can open, and a fact with a phone number or an e-mail address are shown to the group only when you choose to: open the fact and show it\./,
      ),
    ).toBeTruthy();
  });
});
