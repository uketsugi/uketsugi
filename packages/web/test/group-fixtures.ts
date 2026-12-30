import type { GroupList } from "@uketsugi/contracts";

/** The people of an organization of three, and what its administrator is shown. */
export const ANN = { id: "0197a000-0000-7000-8000-000000000001", name: "Ann" };
export const BO = { id: "0197a000-0000-7000-8000-000000000002", name: "Bo" };
export const CY = { id: "0197a000-0000-7000-8000-000000000003", name: "Cy" };

/** What the administrator is shown: every group, and everyone to add. */
export const administered: GroupList = {
  groups: [
    { name: "everyone", mine: true, members: [ANN, BO, CY] },
    { name: "design", mine: true, members: [ANN, BO] },
  ],
  people: [ANN, BO, CY],
  administrator: true,
  you: ANN.id,
};
