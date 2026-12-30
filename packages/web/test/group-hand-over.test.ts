// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { administered, BO } from "./group-fixtures.ts";
import { FREE, selling } from "./plan-fixtures.ts";
import { answer, api, mockApi, open } from "./support.ts";

/** Opens the groups page, chooses Bo and presses Hand over, so that the question is showing. */
async function askToHandOver() {
  const user = open("/groups");
  const form = within(await screen.findByRole("region", { name: "Hand the organization over" }));
  await user.selectOptions(form.getByLabelText("Hand the organization to"), BO.id);
  await user.click(form.getByRole("button", { name: "Hand over" }));
}

describe("Handing the organization over", () => {
  mockApi();

  it("says in the hand-over's question what of theirs stays at the payment provider, in the words the edition gives, and nothing where it gives none", async () => {
    const words = "Your card pays for this team’s plan, and handing it over does not move it.";
    const more = "At the provider, what you gave stays.";
    api.use(
      answer("/api/groups", administered),
      answer("/api/capabilities", selling),
      answer("/api/billing", { ...FREE, hand_over: `${words}\n${more}` }),
    );
    await askToHandOver();
    expect(await screen.findByText(words)).toBeTruthy();
    expect(screen.getByText(more)).toBeTruthy();
  });

  it("says nothing of a payment provider in the hand-over's question on an edition that sells no plan", async () => {
    api.use(answer("/api/groups", administered));
    await askToHandOver();
    expect(await screen.findByText(/will be the administrator/)).toBeTruthy();
    expect(screen.queryByText(/card/)).toBeNull();
  });
});
