/**
 * What a page does when its server stops answering: it asks the server, less often the longer it
 * does not answer and not at all from a tab nobody sees, until it answers, then asks again whatever failed for want of an answer. Nobody has to press "Try
 * again", and the footer says what the page knows meanwhile.
 */
import { type CapabilityDescriptor } from "@uketsugi/contracts";
import { type QueryClient } from "@tanstack/react-query";
import { capabilitiesQuery, flagQuery } from "./api.ts";
import { NoAnswer, request } from "./request.ts";

/** How long the page waits before the first ask of a server that did not answer, and how much longer before each next, up to the most. */
const FIRST_MS = 3_000;
const GROWTH = 1.5;
const MOST_MS = 60_000;

/** Whether the server has not answered and the page is still asking: the footer reads it. */
export const serverLostQuery = flagQuery("server-lost");

const watching = new WeakSet<QueryClient>();

/** Starts asking for the server, once however many requests failed. */
export function watchServer(client: QueryClient): void {
  if (watching.has(client)) return;
  watching.add(client);
  client.setQueryData(serverLostQuery.queryKey, true);
  let wait = FIRST_MS;
  const ask = () => {
    request<CapabilityDescriptor>("/api/capabilities").then(
      (answered) => {
        watching.delete(client);
        client.setQueryData(capabilitiesQuery.queryKey, answered);
        client.setQueryData(serverLostQuery.queryKey, false);
        void client.refetchQueries({
          predicate: (query) =>
            query.state.status === "error" && query.state.error instanceof NoAnswer,
        });
      },
      () => {
        wait = Math.min(wait * GROWTH, MOST_MS);
        later();
      },
    );
  };
  // A tab nobody sees asks nothing: it asks at once when it is shown again.
  const turn = () => {
    if (!document.hidden) return ask();
    const shown = () => {
      if (document.hidden) return;
      window.removeEventListener("visibilitychange", shown);
      wait = FIRST_MS;
      ask();
    };
    window.addEventListener("visibilitychange", shown);
  };
  const later = () => setTimeout(turn, wait);
  later();
}
