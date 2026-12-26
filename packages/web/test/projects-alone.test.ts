// @vitest-environment jsdom
import { within, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { hostedCapabilities, projects } from "./fixtures.ts";
import { answer, api, mockApi, open } from "./support.ts";

describe("Projects, for a person who is alone", () => {
  mockApi();

  it("offers no choice on a server with one person, and says why", async () => {
    api.use(answer("/api/projects", { ...projects, sharing: false }));
    open("/projects");
    const sentence = await screen.findByText(
      (_, element) =>
        element?.tagName === "P" &&
        element.textContent ===
          "You are the only person here, so everything is private to you. To add someone, run ukt invite <name> on the computer the server runs on.",
    );
    expect(within(sentence).getByText("ukt invite <name>").tagName).toBe("CODE");
    const table = within(await screen.findByRole("table", { name: /Your projects/ }));
    expect(table.queryByRole("button", { name: /Share|Keep/ })).toBeNull();
  });

  it("says how to add someone in the edition's words when the person is alone", async () => {
    api.use(
      answer("/api/projects", { ...projects, sharing: false }),
      answer("/api/capabilities", hostedCapabilities),
    );
    open("/projects");
    expect(
      await screen.findByText(
        "You are the only person here, so everything is private to you. To add someone, make an invitation link on the Groups page.",
      ),
    ).toBeTruthy();
    const table = within(await screen.findByRole("table", { name: /Your projects/ }));
    expect(table.queryByRole("button", { name: /Share|Keep/ })).toBeNull();
  });
});
