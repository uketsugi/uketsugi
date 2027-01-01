/**
 * A stand-in for a server a program under test talks to, served on this machine: it keeps what it
 * was sent and answers what the test says, in JSON. A model provider's API (`provider.ts`) and
 * the `ukt` servers of the command line's tests are built on it.
 */
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";

/** A request as the stand-in received it, its body whole. */
export interface Heard {
  readonly method: string;
  readonly path: string;
  readonly headers: IncomingHttpHeaders;
  readonly body: string;
}

/** What a request is answered with: 200 and `{}` unless it says; an object is sent as JSON, a string as it is. */
export interface Answer {
  readonly status?: number;
  readonly body?: object | string;
  /** Headers of the answer beside its content type. */
  readonly headers?: Record<string, string>;
}

export interface FakeServer {
  /** Where it is served, `http://127.0.0.1:<port>`. */
  readonly url: string;
  /** Every request received, in order, a request being there when it is answered. */
  readonly received: Heard[];
  /** What each request from now on is answered with. */
  answerWith(answer: (heard: Heard) => Answer | Promise<Answer>): void;
  /** Stops it, and whatever connection is still open. */
  close(): Promise<void>;
}

/** Starts one on `port` (a free one when left out) and answers with `answer`, or 200 and `{}`. */
export async function startFakeServer(
  answer: (heard: Heard) => Answer | Promise<Answer> = () => ({}),
  port = 0,
): Promise<FakeServer> {
  const received: Heard[] = [];
  let answering = answer;
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const heard = {
        method: request.method ?? "",
        path: request.url ?? "",
        headers: request.headers,
        body: Buffer.concat(chunks).toString("utf8"),
      };
      received.push(heard);
      void Promise.resolve(answering(heard)).then(({ status = 200, body = {}, headers = {} }) => {
        response.writeHead(status, { "content-type": "application/json", ...headers });
        response.end(typeof body === "string" ? body : JSON.stringify(body));
      });
    });
  });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    received,
    answerWith(next) {
      answering = next;
    },
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
