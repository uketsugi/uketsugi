import { connect, Socket } from "node:net";
import { expect, test } from "vitest";
import { DEFAULT_PORT } from "../src/no-default-port.ts";

// The guard refuses before it connects, so these never reach a server. The first check keeps it so:
// were the guard not in place, nothing here would be asked.
test("a connection to the default port fails, by a socket and by fetch, and names the test", async () => {
  expect(Socket.prototype.connect.name).toBe("guarded");

  expect(() => connect(DEFAULT_PORT, "127.0.0.1")).toThrow(
    /a connection to the default port fails.*opened a connection to port 7410/s,
  );
  const failed = await fetch(`http://127.0.0.1:${DEFAULT_PORT}/`).catch((error: Error) => error);
  expect(String((failed as { cause?: unknown }).cause)).toContain("opened a connection");
});
