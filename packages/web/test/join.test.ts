// @vitest-environment jsdom
import {
  API_CSRF_HEADER,
  API_REQUEST_SCHEMAS,
  type JoinLook,
  type JoinRequest,
} from "@uketsugi/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { session } from "./fixtures.ts";
import { api, mockApi, open, violations } from "./support.ts";

const SECRET = `ukv_${"a".repeat(48)}`;
const ADDRESS = `/join#${SECRET}`;

const offered: JoinLook = {
  team: "Ana",
  people: 3,
  your_name: "Bob",
  unreadable_facts: 0,
  ends: null,
  refusal: null,
};

/** A server that shows `look` and records every press, answering it with `joined`. */
function serving(
  look: JoinLook,
  joined: () => Response = () => HttpResponse.json({ already: false }),
) {
  const looked: { body: JoinRequest; csrf: string | null }[] = [];
  const pressed: { body: JoinRequest; csrf: string | null }[] = [];
  api.use(
    http.post("*/api/team/join/look", async ({ request }) => {
      looked.push({
        body: (await request.json()) as JoinRequest,
        csrf: request.headers.get(API_CSRF_HEADER),
      });
      return HttpResponse.json(look);
    }),
    http.post("*/api/team/join", async ({ request }) => {
      pressed.push({
        body: (await request.json()) as JoinRequest,
        csrf: request.headers.get(API_CSRF_HEADER),
      });
      return joined();
    }),
  );
  return { looked, pressed };
}

describe("Join", () => {
  mockApi();

  it("says what joining does before anything is done, in the words the person is told", async () => {
    const server = serving(offered);
    open(ADDRESS);
    expect(await screen.findByRole("heading", { name: "Join Ana’s team" })).toBeTruthy();
    expect(screen.getByText("Three people are in this team.")).toBeTruthy();
    expect(screen.getByLabelText("Your name in the team")).toHaveProperty("value", "Bob");
    // It is a person's name, held to the limit of one, which the contract states.
    expect(screen.getByLabelText("Your name in the team")).toHaveProperty(
      "maxLength",
      (API_REQUEST_SCHEMAS.PersonName.properties as { name: { maxLength: number } }).name.maxLength,
    );
    expect(
      screen.getByText(
        "Your teammates see this name, and what you choose to share from then on. Nothing else of yours.",
      ),
    ).toBeTruthy();
    const form = screen.getByLabelText("Your name in the team").closest("form") as HTMLElement;
    const promises = within(form)
      .getAllByRole("listitem")
      .map((item) => item.textContent);
    expect(promises).toEqual([
      "Your memory comes with you and stays private. Nobody in the team can see it, Ana included.",
      "You choose what to share, one project at a time. When you share a project, your teammates also see the facts you recorded there earlier that they could check for themselves. What you told your agents stays yours until you open the fact and show it.",
      "The administrator can read what is shared in any group. They can add themselves to any group in the team and read everything shared there, what was shared before as well. The people of the group see it on the Groups page when it happens.",
      "You join the group everyone. An administrator adds you to other groups; the Groups page shows which you are in.",
      "Your agents stay connected. You do not have to set anything up again.",
      "You can leave later. What you shared stays with the team. Everything else leaves with you.",
    ]);
    expect(screen.getByRole("button", { name: "Join Ana’s team" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Not now" })).toBeTruthy();
    // It asked what the invitation is, with the secret in the body and the session's own check, and changed nothing.
    expect(server.looked).toEqual([{ body: { invitation: SECRET }, csrf: session.csrf }]);
    expect(server.pressed).toEqual([]);
    // It says nothing of plans or payment.
    expect(document.body.textContent).not.toMatch(
      /plan|pay|price|billing|subscription|trial|free/i,
    );
    expect(await violations()).toEqual([]);
  });

  it("tells a person what joining ends of their own plan, before they press and in a sentence the server wrote", async () => {
    const ends =
      "Your Personal plan ends when you join, because the team’s plan covers you. The unused part of this month, $7.20, goes back to your card.";
    const server = serving({ ...offered, ends });
    open(ADDRESS);
    const note = await screen.findByText(ends);
    expect(note.getAttribute("role")).toBe("note");
    expect(server.pressed).toEqual([]);
  });

  it("tells a person who will lose facts how many", async () => {
    serving({ ...offered, unreadable_facts: 12 });
    open(ADDRESS);
    expect(
      await screen.findByText(
        "12 facts in your present organization were written by people who have left it. You will not be able to read them after you join.",
      ),
    ).toBeTruthy();
  });

  it("joins them on their press, with the name they typed and the link the page showed, and goes on to Projects", async () => {
    const server = serving({ ...offered, your_name: null });
    const user = open(ADDRESS);
    const join = await screen.findByRole("button", { name: "Join Ana’s team" });
    expect(join).toHaveProperty("disabled", true);
    await user.type(screen.getByLabelText("Your name in the team"), "Bobby");
    await user.click(join);
    await waitFor(() =>
      expect(server.pressed).toEqual([
        { body: { invitation: SECRET, name: "Bobby" }, csrf: session.csrf },
      ]),
    );
    expect(await screen.findByRole("heading", { name: "Projects" })).toBeTruthy();
  });

  it("changes nothing on Not now", async () => {
    const server = serving(offered);
    const user = open(ADDRESS);
    await user.click(await screen.findByRole("button", { name: "Not now" }));
    expect(await screen.findByRole("heading", { name: "Facts" })).toBeTruthy();
    expect(server.pressed).toEqual([]);
  });

  it("tells a person who typed a name someone has, and joins nobody", async () => {
    serving(offered, () =>
      HttpResponse.json(
        {
          error: {
            code: "conflict",
            what: "Someone in this team is already called Bob.",
            meaning: "Nothing was changed.",
            next: "Choose another name.",
            retry: false,
          },
        },
        { status: 409 },
      ),
    );
    const user = open(ADDRESS);
    await user.click(await screen.findByRole("button", { name: "Join Ana’s team" }));
    const alert = within(await screen.findByRole("alert"));
    expect(alert.getByText("Someone in this team is already called Bob.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Join Ana’s team" })).toBeTruthy();
  });

  describe("shows a link that cannot be used as the sentence that says why, with no button to press", () => {
    const CASES: [string, JoinLook][] = [
      [
        "You are already in Carol’s team, and you can be in only one at a time. To join this one, leave Carol’s team on the Groups page, then open this link again.",
        {
          ...offered,
          refusal:
            "You are already in Carol’s team, and you can be in only one at a time. To join this one, leave Carol’s team on the Groups page, then open this link again.",
        },
      ],
      [
        "You are the administrator of a team with 2 other people in it. To join this one, hand your team over to one of them on the Groups page and leave it, then open this link again.",
        {
          ...offered,
          refusal:
            "You are the administrator of a team with 2 other people in it. To join this one, hand your team over to one of them on the Groups page and leave it, then open this link again.",
        },
      ],
      ["You are already in Ana’s team.", { ...offered, refusal: "You are already in Ana’s team." }],
      [
        "This link has already been used, and each link works once. Ask for a new one.",
        {
          ...offered,
          refusal: "This link has already been used, and each link works once. Ask for a new one.",
        },
      ],
      [
        "This link stopped working on March 3, 2027. Ask for a new one.",
        { ...offered, refusal: "This link stopped working on March 3, 2027. Ask for a new one." },
      ],
      [
        "This link does not work. Ask for a new one.",
        {
          team: null,
          people: 0,
          your_name: null,
          unreadable_facts: 0,
          ends: null,
          refusal: "This link does not work. Ask for a new one.",
        },
      ],
      [
        "Ana’s team has no free seat for you. Ana can add one on the Plan page, and this link will work then.",
        {
          ...offered,
          refusal:
            "Ana’s team has no free seat for you. Ana can add one on the Plan page, and this link will work then.",
        },
      ],
    ];
    it.each(CASES)("%s", async (sentence, look) => {
      const server = serving(look);
      open(ADDRESS);
      expect(within(await screen.findByRole("alert")).getByText(sentence)).toBeTruthy();
      // A link that will bring nobody in does not stand under "Join …'s team".
      expect(screen.getByRole("heading", { name: "This invitation" })).toBeTruthy();
      expect(screen.queryByRole("heading", { name: /^Join / })).toBeNull();
      expect(screen.queryByRole("button", { name: /Join/ })).toBeNull();
      expect(server.pressed).toEqual([]);
      expect(await violations()).toEqual([]);
    });
  });

  it("is a link that does not work when the address holds none, says a mail program may have cut it short, and asks nothing", async () => {
    const server = serving(offered);
    open("/join");
    expect(
      within(await screen.findByRole("alert")).getByText(
        /This link does not work: the end of it is missing. A mail program can cut a long link short/,
      ),
    ).toBeTruthy();
    expect(server.looked).toEqual([]);
  });
});
