// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { retries, retriesDetail } from "./fixtures.ts";
import { answer, api, mockApi, open } from "./support.ts";

describe("a fact that waits for a check the reader may not give", () => {
  mockApi();

  const waiting = (cannot: "own" | "private_project" | undefined) =>
    answer(`/api/facts/${retries.id}`, {
      ...retriesDetail,
      fact: {
        ...retries,
        status: "unconfirmed",
        can_confirm: false,
        ...(cannot === undefined ? {} : { cannot_confirm: cannot }),
      },
    });

  it("says in one sentence what keeps the button away when the reader keeps the project private", async () => {
    api.use(waiting("private_project"));
    open(`/facts?fact=${retries.id}`);
    expect(
      await screen.findByText(
        "You cannot confirm this fact: you keep its project private, and a check is shared with whoever the project is shared with. Share the project with the people this fact is shared with, on the Projects page, and the button appears.",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Confirm/ })).toBeNull();
  });

  it("says that only another person's check confirms a fact of the reader's own agent", async () => {
    api.use(waiting("own"));
    open(`/facts?fact=${retries.id}`);
    expect(
      await screen.findByText(
        "You cannot confirm this fact: your own agent published it, and only another person’s check confirms it.",
      ),
    ).toBeTruthy();
  });

  it("says nothing where the server gives no reason", async () => {
    api.use(waiting(undefined));
    open(`/facts?fact=${retries.id}`);
    await screen.findByRole("dialog", { name: "Fact" });
    expect(screen.queryByText(/You cannot confirm this fact/)).toBeNull();
  });
});
