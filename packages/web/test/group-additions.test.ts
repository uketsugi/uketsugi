// @vitest-environment jsdom
import type { GroupList } from "@uketsugi/contracts";
import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { groups } from "./fixtures.ts";
import { dayOf } from "../src/time.ts";
import { answer, api, mockApi, open, violations } from "./support.ts";

const ANN = { id: "0197a000-0000-7000-8000-000000000001", name: "Ann" };
const BO = { id: "0197a000-0000-7000-8000-000000000002", name: "Bo" };
const CY = { id: "0197a000-0000-7000-8000-000000000003", name: "Cy" };

describe("Groups, and what the administrator may do in them", () => {
  mockApi();

  it("says that the administrator can add themselves to any group and read what is shared there, and shows who was added, by whom and when", async () => {
    const withAdditions: GroupList = {
      ...groups,
      groups: [
        {
          name: "design",
          mine: true,
          members: [ANN, BO],
          additions: [
            { person: CY, by: ANN, at: "2027-03-03T12:00:00.000Z" },
            { person: ANN, by: ANN, at: "2027-03-04T12:00:00.000Z" },
          ],
        },
        { name: "everyone", mine: true, members: [ANN, BO, CY] },
      ],
    };
    api.use(answer("/api/groups", withAdditions));
    open("/groups");
    const design = within(await screen.findByRole("region", { name: "design" }));
    expect(
      design.getByText(`Cy was added by Ann on ${dayOf("2027-03-03T12:00:00.000Z")}.`),
    ).toBeTruthy();
    expect(
      design.getByText(`Ann added themselves on ${dayOf("2027-03-04T12:00:00.000Z")}.`),
    ).toBeTruthy();
    expect(document.body.textContent).toContain(
      "can add themselves to any group and read everything shared there, what was shared before they were added as well",
    );
    // A group nobody was added to after it was made lists nobody.
    expect(
      within(screen.getByRole("region", { name: "everyone" })).queryByText(/added/),
    ).toBeNull();
    expect(await violations()).toEqual([]);
  });
});
