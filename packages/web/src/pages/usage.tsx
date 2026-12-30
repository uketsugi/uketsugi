/**
 * What a person has used of the day's reads and writes and of what they may hold, and when the
 * day's start again. The Plan page shows it with the plan; the Facts page shows it on a server
 * that limits a day and sells no plan, so a person is not first told by their agent.
 */
import type { Usage } from "@uketsugi/contracts";
import { useQuery } from "@tanstack/react-query";
import { capabilitiesQuery, usageQuery } from "../api.ts";
import { freesWords } from "../ends.ts";
import { Card } from "../ui.tsx";

/** The day's reads and writes and what is held, each against its limit; `full` is what the server says beside them when nothing more can be held. */
export function Used({ usage, full }: { usage: Usage; full?: string | undefined }) {
  const { used, limits } = usage;
  // On a plan of the organization the day's reads and writes are the whole team's, counted together.
  const team = usage.held_by === "organization";
  const rows: [string, number, number][] = [
    [team ? "Reads today, your whole team" : "Reads today", used.reads_today, limits.reads],
    [team ? "Writes today, your whole team" : "Writes today", used.writes_today, limits.writes],
    ["Facts and tasks you hold", used.stored, limits.stored],
  ];
  return (
    <Card label="What you have used">
      <div className="space-y-2 p-4">
        <h2 className="font-semibold">What you have used</h2>
        <dl className="space-y-1">
          {rows.map(([name, spent, of]) => (
            <div key={name} className="flex flex-col sm:flex-row sm:gap-2">
              <dt className="text-ink-muted sm:w-56">{name}</dt>
              <dd className="whitespace-nowrap">
                {spent.toLocaleString("en-US")} of {of.toLocaleString("en-US")}
              </dd>
            </div>
          ))}
        </dl>
        {full === undefined ? null : <p>{full}</p>}
        {team ? (
          <p className="text-ink-muted">
            The day’s reads and writes are counted for your whole team together, and name nobody.
            What you hold is yours alone.
          </p>
        ) : null}
        <p className="text-ink-muted">
          The day’s reads and writes start again {freesWords(usage.day_resets_at)}.
        </p>
      </div>
    </Card>
  );
}

/** The person's day, on a server that counts it; nothing on one that does not. */
export function UsageNow() {
  const counts = useQuery(capabilitiesQuery).data?.features.usage === true;
  const usage = useQuery({ ...usageQuery, enabled: counts }).data;
  return counts && usage !== undefined ? <Used usage={usage} /> : null;
}
