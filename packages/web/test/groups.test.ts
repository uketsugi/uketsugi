// @vitest-environment jsdom
import {
  API_CSRF_HEADER,
  type GroupChanged,
  type GroupList,
  type JoinLink,
} from "@uketsugi/contracts";
import { endsWords } from "../src/ends.ts";
import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { capabilities, groups, hostedCapabilities, session } from "./fixtures.ts";
import { answer, api, mockApi, open, violations } from "./support.ts";

const ANN = { id: "0197a000-0000-7000-8000-000000000001", name: "Ann" };
const BO = { id: "0197a000-0000-7000-8000-000000000002", name: "Bo" };
const CY = { id: "0197a000-0000-7000-8000-000000000003", name: "Cy" };

/** What the administrator is shown: every group, and everyone to add. */
const administered: GroupList = {
  groups: [
    { name: "everyone", mine: true, members: [ANN, BO, CY] },
    { name: "design", mine: true, members: [ANN, BO] },
  ],
  people: [ANN, BO, CY],
  administrator: true,
  you: ANN.id,
};

describe("Groups", () => {
  mockApi();

  it("shows a member the groups they are in and who is in them, with nothing to change", async () => {
    open("/groups");
    const everyone = within(await screen.findByRole("region", { name: "everyone" }));
    expect(everyone.getByText("Ann")).toBeTruthy();
    expect(everyone.getByText("Bo")).toBeTruthy();
    expect(everyone.queryByRole("button")).toBeNull();
    expect(screen.queryByLabelText("Make a group")).toBeNull();
    expect(groups.administrator).toBe(false);
    expect(await violations()).toEqual([]);
  });

  it("lets the administrator make a group, add a person to it and take one out, each with the session's CSRF value", async () => {
    const sent: { path: string; body: unknown; csrf: string | null }[] = [];
    const changed = (name: string, members: GroupChanged["group"]["members"]): GroupChanged => ({
      group: { name, mine: true, members },
    });
    api.use(
      answer("/api/groups", administered),
      http.post("*/api/groups", async ({ request }) => {
        sent.push({
          path: "make",
          body: await request.json(),
          csrf: request.headers.get(API_CSRF_HEADER),
        });
        return HttpResponse.json(changed("ops", []), { status: 201 });
      }),
      http.post("*/api/groups/design/members", async ({ request }) => {
        sent.push({
          path: "add",
          body: await request.json(),
          csrf: request.headers.get(API_CSRF_HEADER),
        });
        return HttpResponse.json(changed("design", [ANN, BO, CY]));
      }),
      http.post("*/api/groups/design/members/:person/remove", async ({ params, request }) => {
        sent.push({
          path: "remove",
          body: params.person,
          csrf: request.headers.get(API_CSRF_HEADER),
        });
        return HttpResponse.json(changed("design", [ANN]));
      }),
    );
    const user = open("/groups");
    const design = within(await screen.findByRole("region", { name: "design" }));
    await user.selectOptions(design.getByLabelText("Add to design"), CY.id);
    await user.click(design.getByRole("button", { name: "Add" }));
    await user.click(design.getByRole("button", { name: "Take Bo out of design" }));
    await user.type(screen.getByLabelText("Make a group"), "ops");
    await user.click(screen.getByRole("button", { name: "Make the group" }));
    await screen.findByRole("region", { name: "design" });
    expect(sent).toEqual([
      { path: "add", body: { person: CY.id }, csrf: session.csrf },
      { path: "remove", body: BO.id, csrf: session.csrf },
      { path: "make", body: { name: "ops" }, csrf: session.csrf },
    ]);
    // A provider-signed edition's invitation link is offered only there.
    expect(screen.queryByRole("button", { name: "Make an invitation link" })).toBeNull();
  });

  it("lets the administrator hand the organization to another person, asking first, with the session's CSRF value", async () => {
    const sent: { body: unknown; csrf: string | null }[] = [];
    api.use(
      answer("/api/groups", administered),
      http.post("*/api/administrator", async ({ request }) => {
        sent.push({ body: await request.json(), csrf: request.headers.get(API_CSRF_HEADER) });
        return HttpResponse.json({ ...administered, administrator: false });
      }),
    );
    const user = open("/groups");
    const form = within(await screen.findByRole("region", { name: "Hand the organization over" }));
    const choices = form.getAllByRole("option").map((option) => option.textContent);
    expect(choices).toEqual(["Choose a person", "Bo", "Cy"]);
    await user.selectOptions(form.getByLabelText("Hand the organization to"), BO.id);
    await user.click(form.getByRole("button", { name: "Hand over" }));
    expect(sent).toEqual([]);
    await user.click(await screen.findByRole("button", { name: "Yes, hand it to Bo" }));
    await screen.findByRole("region", { name: "design" });
    expect(sent).toEqual([{ body: { person: BO.id }, csrf: session.csrf }]);
  });

  it("offers no hand-over to a person who is not the administrator", async () => {
    open("/groups");
    await screen.findByRole("region", { name: "everyone" });
    expect(screen.queryByRole("region", { name: "Hand the organization over" })).toBeNull();
  });

  it("offers the administrator no hand-over while they are the only person", async () => {
    api.use(answer("/api/groups", { ...administered, people: [ANN] }));
    open("/groups");
    await screen.findByRole("region", { name: "everyone" });
    expect(screen.queryByRole("region", { name: "Hand the organization over" })).toBeNull();
  });

  it("asks the administrator before a person is removed from the organization, says what happens to them, and offers no Remove beside their own name", async () => {
    const sent: string[] = [];
    api.use(
      answer("/api/capabilities", hostedCapabilities),
      answer("/api/groups", administered),
      http.post("*/api/groups/everyone/members/:person/remove", ({ params }) => {
        sent.push(String(params["person"]));
        return HttpResponse.json({ group: administered.groups[0] });
      }),
    );
    const user = open("/groups");
    const everyone = within(await screen.findByRole("region", { name: "everyone" }));
    expect(everyone.queryByRole("button", { name: "Take Ann out of everyone" })).toBeNull();
    await user.click(everyone.getByRole("button", { name: "Take Bo out of everyone" }));
    expect(
      await screen.findByText(
        /Bo keeps what is private and goes on alone, in an organization of their own, with the same sign-in\. What they shared stays here, under their name\./,
      ),
    ).toBeTruthy();
    expect(sent).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Remove Bo" }));
    await waitFor(() => expect(sent).toEqual([BO.id]));
  });

  describe("seats, where the server sells them", () => {
    const selling = {
      ...hostedCapabilities,
      features: { ...hostedCapabilities.features, billing: true },
    };

    it("tells the administrator that a removed person's seat is free at once and what they pay is not lowered for them", async () => {
      api.use(answer("/api/capabilities", selling), answer("/api/groups", administered));
      const user = open("/groups");
      const everyone = within(await screen.findByRole("region", { name: "everyone" }));
      await user.click(everyone.getByRole("button", { name: "Take Bo out of everyone" }));
      expect(
        await screen.findByText(
          /Their seat is free at once for the next person\. What you pay does not go down until you lower the seats on the Plan page\./,
        ),
      ).toBeTruthy();
    });

    it("tells a member that their seat is free at once, and says nothing of seats where none is sold", async () => {
      const held = {
        facts: 0,
        tasks: 0,
        sessions: 0,
        task_notes: 0,
        confirmations: 0,
        groups: [],
        others_facts: 0,
        others_tasks: 0,
        left_teams: [],
        blocked: null,
      };
      api.use(answer("/api/capabilities", selling), answer("/api/account/contents", held));
      const user = open("/groups");
      const card = within(await screen.findByRole("region", { name: "Leave this team" }));
      await user.click(await card.findByRole("button", { name: "Leave this team…" }));
      expect(
        await screen.findByText(/Your seat is free at once for the next person\./),
      ).toBeTruthy();
    });

    it("says nothing of seats in a removal question where the server sells none", async () => {
      api.use(answer("/api/capabilities", hostedCapabilities), answer("/api/groups", administered));
      const user = open("/groups");
      const everyone = within(await screen.findByRole("region", { name: "everyone" }));
      await user.click(everyone.getByRole("button", { name: "Take Bo out of everyone" }));
      await screen.findByText(/keeps what is private/);
      expect(screen.queryByText(/seat/)).toBeNull();
    });
  });

  describe("leaving the team", () => {
    const held = {
      facts: 20,
      tasks: 4,
      sessions: 1,
      task_notes: 0,
      confirmations: 0,
      groups: [
        { name: "everyone", other_members: 2, facts: 9, tasks: 1 },
        { name: "design", other_members: 1, facts: 3, tasks: 2 },
      ],
      others_facts: 0,
      others_tasks: 0,
      left_teams: [],
      blocked: null,
    };

    it("asks first, in words that say how much stays and what to do to take it back, and sends nothing until the person agrees", async () => {
      const sent: { csrf: string | null }[] = [];
      api.use(
        answer("/api/capabilities", hostedCapabilities),
        answer("/api/account/contents", held),
        http.post("*/api/team/leave", ({ request }) => {
          sent.push({ csrf: request.headers.get(API_CSRF_HEADER) });
          return new HttpResponse(null, { status: 204 });
        }),
      );
      const user = open("/groups");
      const card = within(await screen.findByRole("region", { name: "Leave this team" }));
      await user.click(await card.findByRole("button", { name: "Leave this team…" }));
      const dialog = within(await screen.findByRole("alertdialog"));
      expect(dialog.getByText("Leave this team?")).toBeTruthy();
      expect(
        dialog.getByText(
          "12 facts and 3 tasks you shared stay with the team, under your name. You will not see them in the dashboard or in your agents’ answers any more, but you can still download them from Your data. Everything private leaves with you. If you delete your account later, the shared facts go too. What you showed the team, one fact at a time, stays shown, and after you have left you cannot take it back. If you want to take back what you shared or showed, do it first: make those projects private on the Projects page, and use “Take it back” on a fact you showed.",
        ),
      ).toBeTruthy();
      await user.click(dialog.getByRole("button", { name: "Stay" }));
      expect(sent).toEqual([]);
      await user.click(await card.findByRole("button", { name: "Leave this team…" }));
      await user.click(await screen.findByRole("button", { name: "Leave the team" }));
      await waitFor(() => expect(sent).toEqual([{ csrf: session.csrf }]));
    });

    it("is not offered to the administrator, nor where a server has no provider to sign in through", async () => {
      api.use(answer("/api/capabilities", hostedCapabilities), answer("/api/groups", administered));
      open("/groups");
      await screen.findByRole("region", { name: "everyone" });
      expect(screen.queryByRole("region", { name: "Leave this team" })).toBeNull();
    });

    it("is not offered on a server with no provider", async () => {
      open("/groups");
      await screen.findByRole("region", { name: "everyone" });
      expect(screen.queryByRole("region", { name: "Leave this team" })).toBeNull();
    });
  });

  describe("where people sign in at a provider", () => {
    const LINK: JoinLink = {
      link: "https://mcp.example.com/auth/login?invite=ukv_aaaa",
      expires_at: new Date(2027, 0, 2, 14, 30).toISOString(),
    };
    /** What the page sent to `path`, with the session's CSRF value, for a server that answers `answered`. */
    const serving = (answered: () => Response) => {
      const sent: { path: string; body: unknown; csrf: string | null }[] = [];
      const record = (path: string) =>
        http.post(`*${path}`, async ({ request }) => {
          sent.push({
            path,
            body: await request.json(),
            csrf: request.headers.get(API_CSRF_HEADER),
          });
          return answered();
        });
      api.use(
        answer("/api/capabilities", hostedCapabilities),
        answer("/api/groups", administered),
        record("/api/join-links"),
        record("/api/name"),
      );
      return sent;
    };
    const ok = () => HttpResponse.json(LINK, { status: 201 });

    it("asks a person with no name for the one their teammates will see, once, and makes no link until it is given", async () => {
      const sent = serving(() => new HttpResponse(null, { status: 204 }));
      api.use(
        answer("/api/session", { ...session, person: null }),
        http.post("*/api/join-links", () => HttpResponse.json(LINK, { status: 201 })),
      );
      const user = open("/groups");
      const question = await screen.findByLabelText("What name should your teammates see?");
      // The name has one place, and the link holds no second field for it.
      expect(screen.queryByLabelText("Your name")).toBeNull();
      expect(screen.getAllByRole("textbox", { name: /name/i })).toHaveLength(1);
      const make = screen.getByRole("button", { name: "Make an invitation link" });
      expect((make as HTMLButtonElement).disabled).toBe(true);
      expect(
        screen.getByText("First give your name, above, and save it. Then make the link."),
      ).toBeTruthy();
      await user.type(question, "Ann");
      api.use(answer("/api/session", { ...session, person: "Ann" }));
      await user.click(screen.getByRole("button", { name: "Save the name" }));
      await waitFor(() =>
        expect(sent).toEqual([{ path: "/api/name", body: { name: "Ann" }, csrf: session.csrf }]),
      );
      await waitFor(() =>
        expect(
          screen.getByRole<HTMLButtonElement>("button", { name: "Make an invitation link" })
            .disabled,
        ).toBe(false),
      );
      expect(
        screen.queryByText("First give your name, above, and save it. Then make the link."),
      ).toBeNull();
    });

    it("says what the server says of a name someone in the organization has, and nothing more", async () => {
      serving(() =>
        HttpResponse.json(
          {
            error: {
              code: "conflict",
              what: "Someone here is already called Ana.",
              meaning: "Nothing was changed.",
              next: "Choose another name.",
              retry: false,
            },
          },
          { status: 409 },
        ),
      );
      api.use(answer("/api/session", { ...session, person: null }));
      const user = open("/groups");
      await user.type(await screen.findByLabelText("What name should your teammates see?"), "Ana");
      await user.click(screen.getByRole("button", { name: "Save the name" }));
      const alert = within(await screen.findByRole("alert"));
      expect(alert.getByText("Someone here is already called Ana.")).toBeTruthy();
      expect(alert.getByText("Choose another name.")).toBeTruthy();
      // What is wrong with a name is all a refused name says.
      expect(alert.queryByText("Nothing was changed.")).toBeNull();
    });

    it("asks a person who has a name for nothing, and says when the link ends as people write it", async () => {
      const sent = serving(ok);
      const user = open("/groups");
      await user.click(await screen.findByRole("button", { name: "Make an invitation link" }));
      expect(await screen.findByText(LINK.link)).toBeTruthy();
      expect(screen.queryByLabelText("What name should your teammates see?")).toBeNull();
      expect(sent).toEqual([{ path: "/api/join-links", body: {}, csrf: session.csrf }]);
      const ends = endsWords(LINK.expires_at, new Date(2026, 11, 26, 14, 30, 1));
      expect(ends).toBe("2 January 2027, 14:30 (6 days left)");
      expect(screen.getByText(/^This link works until .*\.$/).textContent).toMatch(
        /^This link works until \d{1,2} [A-Z][a-z]+ \d{4}, \d\d:\d\d \(.+\)\.$/,
      );
      expect(document.body.textContent).not.toContain("T14:30");
      // A group besides everyone exists: the link's person is in everyone only.
      expect(screen.getByText(/^Whoever opens it joins the group/).textContent).toBe(
        "Whoever opens it joins the group everyone only. Add them to another group on its card once they have joined.",
      );
    });

    it("says at once, beside the link, that nobody can use it yet, where the edition says so, and nothing otherwise", async () => {
      const note =
        "Nobody can join with this link yet: every seat of your Team plan is taken. Add a seat on the Plan page, and the link will work then.";
      serving(() => HttpResponse.json({ ...LINK, note }, { status: 201 }));
      const user = open("/groups");
      await user.click(await screen.findByRole("button", { name: "Make an invitation link" }));
      expect(await screen.findByText(LINK.link)).toBeTruthy();
      expect(screen.getByRole("note").textContent).toBe(note);
    });

    it("says nothing of seats where the edition has nothing to say", async () => {
      serving(ok);
      const user = open("/groups");
      await user.click(await screen.findByRole("button", { name: "Make an invitation link" }));
      expect(await screen.findByText(LINK.link)).toBeTruthy();
      expect(screen.queryByRole("note")).toBeNull();
    });

    it("lets the person change the name, which the top bar then shows", async () => {
      const sent = serving(() => new HttpResponse(null, { status: 204 }));
      const user = open("/groups");
      const name = await screen.findByLabelText("Your name");
      expect((name as HTMLInputElement).value).toBe("Dana");
      await user.clear(name);
      await user.type(name, "Dana M");
      let sessions = 0;
      api.use(
        http.get("*/api/session", () => {
          sessions += 1;
          return HttpResponse.json({ ...session, person: "Dana M" });
        }),
      );
      await user.click(screen.getByRole("button", { name: "Save the name" }));
      await waitFor(() =>
        expect(sent).toEqual([{ path: "/api/name", body: { name: "Dana M" }, csrf: session.csrf }]),
      );
      expect(await within(screen.getByRole("banner")).findByText("Dana M")).toBeTruthy();
      expect(sessions).toBeGreaterThan(0);
    });

    it("says to a person alone how to add someone, in the edition's words", async () => {
      api.use(
        answer("/api/capabilities", hostedCapabilities),
        answer("/api/groups", { groups: [], people: [], administrator: true, you: ANN.id }),
      );
      open("/groups");
      expect(
        await screen.findByText(
          "You are the only person here, so everything is private to you. To add someone, make an invitation link below.",
        ),
      ).toBeTruthy();
      expect(document.body.textContent).not.toMatch(/on this server|on the Groups page/);
    });

    it("shows the open edition's command as code, with no backtick in sight", async () => {
      api.use(
        answer("/api/capabilities", capabilities),
        answer("/api/groups", { groups: [], people: [], administrator: true, you: ANN.id }),
      );
      open("/groups");
      const command = await screen.findByText("ukt invite <name>");
      expect(command.tagName).toBe("CODE");
      expect(document.body.textContent).not.toContain("`");
    });
  });
});
