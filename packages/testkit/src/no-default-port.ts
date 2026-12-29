/**
 * Vitest set-up for every test file in the workspace (`vitest.config.ts`): a test that opens a
 * connection to port 7410, the port a server listens on when it is told none (`DEFAULT_PORT` in
 * `@uketsugi/server`), fails, and its error names the test.
 *
 * On a person's machine that port is their own server's. A test that asks it, by `fetch` or by a
 * socket, asks a server that is not the test's, and what the test sees depends on whether that
 * server is up. Tests give the server they start a port of their own (`0`, or `unusedPort()`),
 * and mock `DEFAULT_PORT` where a verb reads it. The check is on the socket's connect, which
 * `fetch` and `node:net` both go through, so nothing has to be searched for.
 */
import { Socket } from "node:net";
import { afterEach, expect } from "vitest";

/** The port `ukt serve` listens on when told none. `cli/test/default-port.test.ts` holds it to the real constant. */
export const DEFAULT_PORT = 7410;

const connectTo = Reflect.get(Socket.prototype, "connect") as (
  this: Socket,
  ...args: unknown[]
) => Socket;

/** The port a call to `Socket.connect` asks for: `connect(port, host)`, `connect({ port })`, `connect([options])` as `net.connect` makes it, or neither (a path). */
function portOf(args: readonly unknown[]): number | null {
  // `net.connect` hands the socket its arguments already normalized, as `[options, callback]`.
  const [first] = Array.isArray(args[0]) ? (args[0] as unknown[]) : args;
  const given = typeof first === "object" && first !== null && "port" in first ? first.port : first;
  const port = Number(given);
  return typeof given === "number" || typeof given === "string" ? port : null;
}

/** What the test of this file did that the guard refused; code that asks a server catches its failures, so the refusal alone would not fail the test. */
const refused: string[] = [];

Socket.prototype.connect = function guarded(this: Socket, ...args: unknown[]): Socket {
  if (portOf(args) === DEFAULT_PORT) {
    const message = `The test "${expect.getState().currentTestName ?? "(outside a test)"}" opened a connection to port ${DEFAULT_PORT}, which is where a person's own server listens. Give what it starts or asks a port of its own, and mock DEFAULT_PORT where a verb reads it.`;
    refused.push(message);
    throw new Error(message);
  }
  return connectTo.apply(this, args);
};

afterEach(() => {
  const found = refused.splice(0);
  // The test that proves the guard refuses on purpose, and says so.
  if (
    found.length > 0 &&
    !expect.getState().currentTestName?.includes("a connection to the default port fails")
  )
    throw new Error(found[0]);
});
