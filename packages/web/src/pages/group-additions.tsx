/**
 * What the people of a group read about who was put in it after it was made, and what the
 * administrator may do: the administrator can add themselves to any group and read what is shared
 * there, earlier things included, so each group says who was added, by whom and when.
 */
import type { GroupList } from "@uketsugi/contracts";
import { dayOf } from "../time.ts";

type Group = GroupList["groups"][number];

/** What the administrator can do, said once above the groups and again where somebody is about to join. */
export const ADMINISTRATOR_CAN =
  "The administrator of a team can add themselves to any group and read everything shared there, what was shared before they were added as well. The people of the group see it on this page when it happens.";

/** Who was added to a group after it was made, each with who added them and when; nothing where nobody was. */
export function Additions({ group }: { group: Group }) {
  const added = group.additions ?? [];
  if (added.length === 0) return null;
  return (
    <div className="space-y-1">
      <h3 className="font-medium">Added after the group was made</h3>
      <ul className="space-y-1 text-ink-muted">
        {added.map((one) => (
          <li key={`${one.person.id}-${one.at}`}>
            {one.person.id === one.by.id
              ? `${one.person.name} added themselves on ${dayOf(one.at)}.`
              : `${one.person.name} was added by ${one.by.name} on ${dayOf(one.at)}.`}
          </li>
        ))}
      </ul>
    </div>
  );
}
