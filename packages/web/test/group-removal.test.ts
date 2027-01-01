// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { administered, BO } from "./group-fixtures.ts";
import { answer, api, mockApi, open } from "./support.ts";

describe("Groups, taking a person out", () => {
  mockApi();
  afterEach(() => vi.useRealTimers());

  describe("on a server where people have keys of their own", () => {
    const PATH = "*/api/groups/:group/members/:person/remove";
    const refusal = {
      error: {
        code: "forbidden",
        what: "Only the administrator takes people out.",
        meaning: "Nothing was changed.",
        next: "Ask them.",
        retry: false,
      },
    };

    /** Records every removal the page sends, and answers it with `answered`. */
    function removals(answered: () => Response) {
      const sent: string[] = [];
      api.use(
        answer("/api/groups", administered),
        http.post(PATH, ({ params }) => {
          sent.push(`${String(params["group"])}/${String(params["person"])}`);
          return answered();
        }),
      );
      return sent;
    }
    const ok = () => HttpResponse.json({ group: administered.groups[0] });

    it("asks before it ends a person's access to the server, says what that does, and sends nothing until the answer is yes", async () => {
      const sent = removals(ok);
      const user = open("/groups");
      const everyone = within(await screen.findByRole("region", { name: "everyone" }));
      await user.click(everyone.getByRole("button", { name: "Remove Bo" }));
      const dialog = within(await screen.findByRole("alertdialog"));
      expect(dialog.getByText("Remove Bo?")).toBeTruthy();
      expect(
        dialog.getByText(
          "Bo’s access to this server ends at once: every key and token of theirs stops working. What they shared stays here, under their name. What was private to them stays too, and nobody can reach it. This cannot be undone.",
        ),
      ).toBeTruthy();
      await user.click(dialog.getByRole("button", { name: "Keep them" }));
      expect(sent).toEqual([]);
      await user.click(everyone.getByRole("button", { name: "Remove Bo" }));
      await user.click(await screen.findByRole("button", { name: "Remove Bo" }));
      await waitFor(() => expect(sent).toEqual([`everyone/${BO.id}`]));
    });

    it("shows the server's words in the question when the removal is refused, and the person stays in the list", async () => {
      removals(() => HttpResponse.json(refusal, { status: 403 }));
      const user = open("/groups");
      const everyone = within(await screen.findByRole("region", { name: "everyone" }));
      await user.click(everyone.getByRole("button", { name: "Remove Bo" }));
      await user.click(await screen.findByRole("button", { name: "Remove Bo" }));
      const dialog = within(await screen.findByRole("alertdialog"));
      expect(await dialog.findByText(refusal.error.what)).toBeTruthy();
      expect(everyone.getByText("Bo")).toBeTruthy();
    });

    it("asks before it takes a person out of a smaller group, and says why it failed", async () => {
      const sent = removals(() => HttpResponse.json(refusal, { status: 403 }));
      const user = open("/groups");
      const design = within(await screen.findByRole("region", { name: "design" }));
      await user.click(design.getByRole("button", { name: "Take Bo out of design" }));
      const dialog = within(await screen.findByRole("alertdialog"));
      expect(
        dialog.getByText(
          "Bo will no longer read what is shared with design, and the projects design owns close to them. What they wrote there stays theirs: they can see, export and delete it on their Projects page. They stay in the organization, and you can add them to the group again.",
        ),
      ).toBeTruthy();
      expect(sent).toEqual([]);
      await user.click(dialog.getByRole("button", { name: "Take Bo out" }));
      expect(await dialog.findByText(refusal.error.what)).toBeTruthy();
      expect(sent).toEqual([`design/${BO.id}`]);
    });

    it("waits two minutes for a change, longer than a read, and then says it may have been made", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
      api.use(
        answer("/api/groups", administered),
        http.post(PATH, async () => {
          await new Promise(() => undefined);
          return HttpResponse.json({});
        }),
      );
      const user = open("/groups");
      const design = within(await screen.findByRole("region", { name: "design" }));
      await user.click(design.getByRole("button", { name: "Take Bo out of design" }));
      await user.click(await screen.findByRole("button", { name: "Take Bo out" }));
      const dialog = within(await screen.findByRole("alertdialog"));
      await vi.advanceTimersByTimeAsync(60_000);
      expect(dialog.queryByRole("alert")).toBeNull();
      expect(dialog.getByRole<HTMLButtonElement>("button", { name: "Take Bo out" }).disabled).toBe(
        true,
      );
      await vi.advanceTimersByTimeAsync(61_000);
      expect(await dialog.findByText("The change may or may not have been made.")).toBeTruthy();
    });

    it("does not say a change was not made when the server could not be reached for one: it may have been", async () => {
      removals(() => HttpResponse.error());
      const user = open("/groups");
      const design = within(await screen.findByRole("region", { name: "design" }));
      await user.click(design.getByRole("button", { name: "Take Bo out of design" }));
      await user.click(await screen.findByRole("button", { name: "Take Bo out" }));
      const dialog = within(await screen.findByRole("alertdialog"));
      expect(await dialog.findByText("The change may or may not have been made.")).toBeTruthy();
      expect(dialog.getByText(/Reload the page to see whether it was/)).toBeTruthy();
      expect(dialog.queryByText(/was not made/)).toBeNull();
      // Pressing it again could make the change twice.
      expect(dialog.queryByRole("button", { name: "Try again" })).toBeNull();
    });
  });
});
