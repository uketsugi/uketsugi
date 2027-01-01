// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import type { GroupList } from "@uketsugi/contracts";
import { administered, ANN, BO } from "./group-fixtures.ts";
import { answer, api, mockApi, open } from "./support.ts";

/** What Bo is shown: the groups he is in, and nobody to add. */
const member: GroupList = {
  groups: [
    { name: "everyone", mine: true, members: [ANN, BO] },
    { name: "design", mine: true, members: [ANN, BO] },
  ],
  people: [],
  administrator: false,
  you: BO.id,
};

describe("Groups, leaving one by yourself", () => {
  mockApi();

  it("asks first, says what is lost and what is kept, and sends nothing until the answer is yes", async () => {
    const left: string[] = [];
    api.use(
      answer("/api/groups", member),
      http.post("*/api/groups/:group/leave", ({ params }) => {
        left.push(String(params["group"]));
        return HttpResponse.json({ ...member, groups: [member.groups[0]] });
      }),
    );
    const user = open("/groups");
    const design = within(await screen.findByRole("region", { name: "design" }));
    await user.click(design.getByRole("button", { name: "Leave design" }));
    const dialog = within(await screen.findByRole("alertdialog"));
    expect(
      dialog.getByText(
        /You will no longer read what is shared with design, and the projects design owns close to you\. What you wrote there stays yours: you can see, export and delete it on your Projects page\./,
      ),
    ).toBeTruthy();
    await user.click(dialog.getByRole("button", { name: "Stay in it" }));
    expect(left).toEqual([]);
    await user.click(design.getByRole("button", { name: "Leave design" }));
    await user.click(await screen.findByRole("button", { name: "Leave design" }));
    await waitFor(() => expect(left).toEqual(["design"]));
  });

  it("offers no way out of everyone, which is the team's own", async () => {
    api.use(answer("/api/groups", member));
    open("/groups");
    const everyone = within(await screen.findByRole("region", { name: "everyone" }));
    expect(everyone.queryByRole("button", { name: /Leave everyone/ })).toBeNull();
  });

  it("tells the administrator how, instead of a button, while others are in the group", async () => {
    api.use(answer("/api/groups", administered));
    open("/groups");
    const design = within(await screen.findByRole("region", { name: "design" }));
    expect(design.queryByRole("button", { name: "Leave design" })).toBeNull();
    expect(design.getByText(/handed the organization to another person/)).toBeTruthy();
  });
});
