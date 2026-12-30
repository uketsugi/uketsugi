import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { activityQuery } from "./api.ts";
import { buttonClass, Empty } from "./ui.tsx";

/** How far back the dashboard looks for an agent's call, in days, where a person has not chosen. */
export const RECENT_DAYS = 7;

/** Whether no agent of the person's has made a call; false while that is not yet known. */
export function useNoAgentYet(): boolean {
  return useQuery(activityQuery(RECENT_DAYS)).data?.recent.length === 0;
}

/** What a page of an agent's work offers while no agent of the person's has made a call in the last `days`. */
export function ConnectAnAgent({ days = RECENT_DAYS }: { days?: number }) {
  return (
    <Empty
      sentence={`No agent of yours has made a call in the last ${days === 1 ? "day" : `${days} days`}`}
    >
      <Link to="/connect" className={buttonClass({ tone: "primary" })}>
        Connect an agent
      </Link>
    </Empty>
  );
}
