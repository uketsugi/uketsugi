/** The sessions that reached the server lately, which a person who has just connected a harness waits to see. */
import type { ActivitySession } from "@uketsugi/contracts";
import { useQuery } from "@tanstack/react-query";
import { Ban, Search, Upload } from "lucide-react";
import { activityQuery } from "../api.ts";
import { Ago, Card, ErrorPanel, Mark, type Look } from "../ui.tsx";

/** How often the recent sessions are read again, so that a first session is seen to arrive. */
const REFRESH_MS = 5000;
/** How far back the recent sessions are asked for, in days. */
const RECENT_DAYS = 7;

const DID: Look = { tone: "ok", icon: Search };
const WROTE: Look = { tone: "ok", icon: Upload };
const REFUSED: Look = { tone: "warn", icon: Ban };

function SessionRow({ session }: { session: ActivitySession }) {
  return (
    <li className="space-y-1 rounded-md border border-line p-3">
      <p>
        <span className="font-semibold">{session.client}</span>{" "}
        <span className="text-ink-muted">
          {session.version === null ? "" : `${session.version} · `}
          <span className="font-mono">{session.session}</span>
        </span>
      </p>
      <p className="text-ink-muted">
        {session.project ?? "no project named"} · last call <Ago at={session.last_call_at} />
      </p>
      <p className="flex flex-wrap gap-1.5">
        {session.last_search_at === null ? null : <Mark look={DID}>searched</Mark>}
        {session.last_publish_at === null ? null : <Mark look={WROTE}>published</Mark>}
        {session.refused_calls === 0 ? null : (
          <Mark look={REFUSED}>{session.refused_calls} refused for a missing project</Mark>
        )}
      </p>
    </li>
  );
}

export function RecentSessions() {
  const activity = useQuery(activityQuery(RECENT_DAYS, REFRESH_MS));
  const sessions = activity.data?.recent ?? [];
  return (
    <Card label="Recent sessions">
      <div className="space-y-3 p-5">
        <h2 className="font-semibold">Recent sessions</h2>
        {activity.isError ? <ErrorPanel error={activity.error} /> : null}
        <p role="status" className="sr-only">
          {activity.isSuccess ? `${sessions.length} recent sessions` : ""}
        </p>
        <ul className="space-y-2">
          {sessions.map((session) => (
            <SessionRow key={session.session} session={session} />
          ))}
        </ul>
        <p className="rounded-md border border-dashed border-line-strong p-3 text-ink-muted">
          Waiting for the {sessions.length === 0 ? "first" : "next"} session… this list updates by
          itself.
        </p>
      </div>
    </Card>
  );
}
