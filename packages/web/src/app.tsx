import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider, type RouterHistory } from "@tanstack/react-router";
import { useState } from "react";
import { messagesQuery, sessionQuery, somebodyElse } from "./api.ts";
import { isGone, isSignedOut, NoAnswer } from "./request.ts";
import { createAppRouter } from "./router.tsx";
import { startWatching } from "./session-watch.ts";
import { watchServer } from "./server-watch.ts";

/**
 * The data cache. A failure is shown with its own "Try again", and a server that did not answer is
 * asked for until it does, which asks again what failed (`server-watch.ts`); a request refused
 * because the cookie ended asks the session again, which shows the sign-in page.
 */
function createQueryClient(): QueryClient {
  const askSession = (error: unknown) => {
    // Once, however many reads were refused: the session is asked again only while it is a person's.
    if (isSignedOut(error) && client.getQueryState(sessionQuery.queryKey)?.status === "success") {
      void somebodyElse(client);
    }
    if (error instanceof NoAnswer) watchServer(client);
  };
  const client = new QueryClient({
    queryCache: new QueryCache({
      onError: (error, query) => {
        if (query.queryKey[0] !== sessionQuery.queryKey[0]) askSession(error);
      },
    }),
    mutationCache: new MutationCache({
      // A change refused as not the person's, or of something gone, means what they were shown is
      // no longer so: the facts and tasks are asked again, and a button goes with the answer.
      onError: (error) => {
        // A change refused for want of a sign-in is said where it was pressed, not by a page that goes.
        if (error instanceof NoAnswer) watchServer(client);
        if (isGone(error) && !isSignedOut(error)) {
          for (const key of ["facts", "tasks"]) void client.invalidateQueries({ queryKey: [key] });
        }
      },
      // What the server tells the person stands on who they are to the plan (a hand-over, a
      // purchase, a departure), which any change they make may have moved: it is asked again.
      onSuccess: () => void client.invalidateQueries({ queryKey: messagesQuery.queryKey }),
    }),
    defaultOptions: { queries: { retry: false } },
  });
  startWatching(client);
  return client;
}

/** The dashboard. `history` is the address bar's unless a test passes its own. */
export function App({ history }: { history?: RouterHistory }) {
  const [client] = useState(createQueryClient);
  const [router] = useState(() => createAppRouter(history));
  return (
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
}
