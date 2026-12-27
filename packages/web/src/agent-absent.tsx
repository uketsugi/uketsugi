import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { activityQuery } from "./api.ts";
import { buttonClass, Empty } from "./ui.tsx";

/** Whether no agent of the person's has made a call; false while that is not yet known. */
export function useNoAgentYet(): boolean {
  return useQuery(activityQuery(7)).data?.recent.length === 0;
}

/** What a page of an agent's work offers while no agent of the person's has made a call. */
export function ConnectAnAgent() {
  return (
    <Empty sentence="No agent of yours has made a call in the last 7 days">
      <Link to="/connect" className={buttonClass({ tone: "primary" })}>
        Connect an agent
      </Link>
    </Empty>
  );
}
