/**
 * What a store leaves connected when it closes after the server cut its connections: nothing,
 * wherever its hold was in being taken again, and whether or not the database answers. Each wait
 * here is for an event, never for a time.
 */
import net from "node:net";
import { createTestDatabase, eventually, onTestServer, TEST_POSTGRES_URL } from "@uketsugi/testkit";
import { describe, expect, test } from "vitest";
import { openServerStore } from "../src/index.ts";

const connectionsOn = async (database: string): Promise<number> =>
  Number(
    (
      (await onTestServer(
        `select count(*)::int as n from pg_stat_activity where datname = '${database}'`,
      )) as { n: number }[]
    )[0]?.n,
  );

/** Lets the event loop turn `times` times: a window of the hold's taking again, with no clock. */
async function turns(times: number): Promise<void> {
  for (let turn = 0; turn < times; turn++) await new Promise((done) => setImmediate(done));
}

describe.runIf(TEST_POSTGRES_URL !== "")("a store closed after its connections were cut", () => {
  test(
    "leaves no connection, whichever step of taking its hold again the close came at",
    { timeout: 60_000 },
    async () => {
      for (const waited of [0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144]) {
        const database = await createTestDatabase();
        const store = await openServerStore({ connectionString: database.url });
        await onTestServer(
          `select pg_terminate_backend(pid) from pg_stat_activity where datname = '${database.name}'`,
        );
        await turns(waited);
        await store.close();
        await eventually(async () => expect(await connectionsOn(database.name)).toBe(0));
        await database.drop();
      }
    },
  );

  test("closes, and leaves nothing connecting, when the database no longer answers", async () => {
    const database = await createTestDatabase();
    const real = new URL(database.url);
    const sockets = new Set<net.Socket>();
    let silent = false;
    let asked: () => void = () => undefined;
    const proxy = net.createServer((socket) => {
      sockets.add(socket);
      socket.on("close", () => sockets.delete(socket));
      socket.on("error", () => undefined);
      if (silent) {
        asked();
        return;
      }
      const onward = net.connect(Number(real.port || 5432), real.hostname);
      sockets.add(onward);
      onward.on("close", () => sockets.delete(onward));
      onward.on("error", () => undefined);
      socket.pipe(onward).pipe(socket);
    });
    await new Promise<void>((ready) => proxy.listen(0, "127.0.0.1", ready));
    const through = new URL(database.url);
    through.hostname = "127.0.0.1";
    through.port = String((proxy.address() as net.AddressInfo).port);
    const store = await openServerStore({ connectionString: through.toString() });
    // The server goes quiet: what is open is cut, and what asks to connect is never answered.
    const retaking = new Promise<void>((done) => (asked = done));
    silent = true;
    for (const socket of sockets) socket.destroy();
    await retaking;
    await store.close();
    await eventually(() => expect(sockets.size).toBe(0));
    await new Promise((done) => proxy.close(done));
    await database.drop();
  });
});
