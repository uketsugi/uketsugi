/**
 * A page belongs to the person it was opened for. The server refuses a request whose sign-in is
 * another person's (`request.ts`); the page is then held: what it shows stays, a change is refused
 * beside itself, and `HeldNote` says who is signed in. It asks who is signed in until the first
 * person is back, and goes on by itself. The server tells people apart by the session's `id`,
 * never by a name, which may be none or be shared.
 */
import { type QueryClient } from "@tanstack/react-query";
import type { DashboardSession } from "@uketsugi/contracts";
import { heldQuery, sessionQuery, type Held } from "./api.ts";
import { NoAnswer, onOtherPerson, pageId, pageIs, request } from "./request.ts";

/** How often a held page asks who is signed in. */
export const HELD_ASK_MS = 2_000;

let timer: ReturnType<typeof setInterval> | undefined;
let asking: Promise<void> | null = null;

/** A new page: for nobody yet, and nothing held. */
export function startWatching(client: QueryClient): void {
  pageIs(null);
  clearInterval(timer);
  asking = null;
  onOtherPerson((name) => {
    setHeld(client, name);
    asking ??= untilFirstIsBack(client);
    return asking;
  });
}

function setHeld(client: QueryClient, other: string | null | false): void {
  const held: Held = other === false ? null : { other };
  client.setQueryData(heldQuery.queryKey, held);
}

/** Resolves when the first person is signed in again, or when nobody is: the reads asked again say which. */
function untilFirstIsBack(client: QueryClient): Promise<void> {
  return new Promise<void>((resolve) => {
    timer = setInterval(() => {
      void request<DashboardSession>("/api/session").then(
        (now) => {
          if (now.id !== pageId()) return setHeld(client, now.person);
          client.setQueryData(sessionQuery.queryKey, now);
          resolve();
        },
        (error: unknown) => (error instanceof NoAnswer ? undefined : resolve()),
      );
    }, HELD_ASK_MS);
  }).then(() => {
    clearInterval(timer);
    asking = null;
    setHeld(client, false);
  });
}
