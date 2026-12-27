// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { mockApi, open } from "./support.ts";

describe("a table on a phone", () => {
  mockApi();

  it("labels each cell by its column, so that a row shown as a card says what each value is", async () => {
    open("/projects");
    const table = within(await screen.findByRole("table", { name: /Your projects/ }));
    const cells = table.getAllByRole("cell");
    const labels = new Set(cells.map((cell) => cell.getAttribute("data-label")));
    expect([...labels]).toEqual(
      expect.arrayContaining(["Project", "Facts you can see", "Treated as", "Join", "Delete"]),
    );
    // A row's controls are cells of the row, however narrow the screen.
    const [, row] = table.getAllByRole("row");
    expect(within(row as HTMLElement).getAllByRole("button").length).toBeGreaterThan(0);
  });
});
