// @vitest-environment jsdom
import { API_CSRF_HEADER, type GroupChanged, type GroupList } from "@uketsugi/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { groups, hostedCapabilities, session } from "./fixtures.ts";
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
          "12 facts and 3 tasks you shared stay with the team, under your name. You will not see them in the dashboard or in your agents’ answers any more, but you can still download them from Your data. Everything private leaves with you. If you want to take back what you shared, first make those projects private on the Projects page.",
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
});
