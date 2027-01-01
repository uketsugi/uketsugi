import type { IncomingMessage, Server } from "node:http";
import type { Socket } from "node:net";

/** What a stop waits for, in ms. */
export interface DrainTimes {
  /** A connection silent for this long that is not being answered is ended. */
  readonly quiet: number;
  /** After this long every connection is ended, answered or not. */
  readonly bound: number;
}

/**
 * What is still being answered after `bound` is cut, and the store is closed after that: the bound
 * is half the 20 s the hosted machine gives a container to stop, so that the close has the other
 * half.
 */
export const DRAIN: DrainTimes = { quiet: 1000, bound: 10_000 };

/** What the log says of calls a stop cut off after the bound. */
const tellCut =
  (bound: number) =>
  (answering: number): void =>
    console.error(
      `uketsugi was stopped while ${answering} call${answering === 1 ? " was" : "s were"} still being answered after ${bound / 1000} s: ${answering === 1 ? "it was" : "they were"} cut off.`,
    );

interface Watch {
  /** The requests of the connection whose answer has not ended. */
  answering: Set<IncomingMessage>;
  read: number;
  since: number;
}

/**
 * The stop of a node server that lets the calls it is answering finish. `close` ends the
 * listener at once, and then ends a connection only when it is neither answering nor has sent a
 * byte for `quiet`: a connection that carries a request is never closed under it, one that
 * sent half a request or nothing is let go after a second, and what is still being answered
 * after `bound` is cut.
 */
export function watchConnections(
  node: Server,
  times: DrainTimes = DRAIN,
  onCut: (answering: number) => void = tellCut(times.bound),
): { close(): Promise<void> } {
  const watches = new Map<Socket, Watch>();
  node.on("connection", (socket) => {
    watches.set(socket, { answering: new Set(), read: 0, since: Date.now() });
    socket.once("close", () => watches.delete(socket));
  });
  node.on("request", (request, response) => {
    const watch = watches.get(request.socket);
    if (watch === undefined) return;
    watch.answering.add(request);
    response.once("close", () => {
      watch.answering.delete(request);
      watch.since = Date.now();
    });
  });
  return {
    close: () =>
      new Promise<void>((done, fail) => {
        const now = Date.now();
        for (const [socket, watch] of watches) {
          watch.since = now;
          watch.read = socket.bytesRead;
        }
        const cut = setTimeout(() => {
          let answering = 0;
          for (const watch of watches.values()) answering += watch.answering.size;
          if (answering > 0) onCut(answering);
          node.closeAllConnections();
        }, times.bound);
        const sweep = setInterval(
          () => {
            const at = Date.now();
            for (const [socket, watch] of watches) {
              if (socket.bytesRead !== watch.read) {
                watch.read = socket.bytesRead;
                watch.since = at;
              } else if (
                ![...watch.answering].some((it) => it.complete) &&
                at - watch.since >= times.quiet
              )
                socket.destroy();
            }
          },
          Math.max(10, Math.min(100, times.quiet / 4)),
        );
        node.close((error) => {
          clearTimeout(cut);
          clearInterval(sweep);
          if (error === undefined) done();
          else fail(error);
        });
      }),
  };
}
