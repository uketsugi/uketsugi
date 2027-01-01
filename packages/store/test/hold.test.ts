/**
 * What a store leaves connected when it closes after the server cut its connections: nothing,
 * wherever its hold was in being taken again, and whether or not the database answers. Each wait
 * here is for an event, never for a time.
 */
import net from "node:net";
import {
  createTestDatabase,
  eventually,
  onTestServer,
  sessionsOn,
  TEST_POSTGRES_URL,
} from "@uketsugi/testkit";
import pg from "pg";
import { describe, expect, test } from "vitest";
import { askForProbes, openServerStore } from "../src/index.ts";

/** Lets the event loop turn `times` times: a window of the hold's taking again, with no clock. */
async function turns(times: number): Promise<void> {
  for (let turn = 0; turn < times; turn++) await new Promise((done) => setImmediate(done));
}

/** Starts `proxy` and gives the database's address with the proxy in the server's place. */
async function addressThrough(proxy: net.Server, url: string): Promise<string> {
  await new Promise<void>((ready) => proxy.listen(0, "127.0.0.1", ready));
  const through = new URL(url);
  through.hostname = "127.0.0.1";
  through.port = String((proxy.address() as net.AddressInfo).port);
  return through.href;
}

describe.runIf(TEST_POSTGRES_URL !== "")("a store closed after its connections were cut", () => {
  test("leaves no connection, whichever step of taking its hold again the close came at", async () => {
    for (const waited of [0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144]) {
      const database = await createTestDatabase();
      const store = await openServerStore({ connectionString: database.url });
      await onTestServer(
        `select pg_terminate_backend(pid) from pg_stat_activity where datname = '${database.name}'`,
      );
      await turns(waited);
      await store.close();
      await eventually(async () => expect(await sessionsOn(database.name)).toBe(0));
      await database.drop();
    }
  });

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
    const through = await addressThrough(proxy, database.url);
    const store = await openServerStore({ connectionString: through });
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

  test("asks PostgreSQL for the probes that end a hold whose client was cut off, and the server takes them", async () => {
    // The backend finds a client gone only by its own keepalives, which are two hours' idle by
    // default; a session may set them for itself, and the server must show that it did.
    const database = await createTestDatabase();
    const client = new pg.Client({ connectionString: database.url });
    await client.connect();
    try {
      await askForProbes(client);
      const shown = await client.query(
        `select current_setting('tcp_keepalives_idle') as idle,
                current_setting('tcp_keepalives_interval') as every,
                current_setting('tcp_keepalives_count') as count`,
      );
      expect(shown.rows).toEqual([{ idle: "10", every: "5", count: "3" }]);
    } finally {
      await client.end();
      await database.drop();
    }
  });

  test("the connection that holds the database asks for them before it takes the lock, and so do the pool's", async () => {
    const database = await createTestDatabase();
    const real = new URL(database.url);
    const sent: Buffer[][] = [];
    const proxy = net.createServer((socket) => {
      const onward = net.connect(Number(real.port || 5432), real.hostname);
      for (const one of [socket, onward]) one.on("error", () => undefined);
      const mine: Buffer[] = [];
      sent.push(mine);
      socket.on("data", (data) => mine.push(data));
      socket.pipe(onward).pipe(socket);
    });
    const through = await addressThrough(proxy, database.url);
    const store = await openServerStore({ connectionString: through });
    try {
      const sessions = sent.map((chunks) => Buffer.concat(chunks).toString("latin1"));
      const holder = sessions.find((said) => said.includes("pg_try_advisory_lock"));
      // The session that takes the lock asks for the probes before it takes it, and so does every other.
      expect(holder).toBeDefined();
      expect(holder?.indexOf("tcp_keepalives_idle")).toBeGreaterThan(-1);
      expect(holder?.indexOf("tcp_keepalives_idle")).toBeLessThan(
        holder?.indexOf("pg_try_advisory_lock") ?? 0,
      );
      expect(
        sessions.filter((said) => said.includes("tcp_keepalives_idle")).length,
      ).toBeGreaterThanOrEqual(2);
    } finally {
      await store.close();
      await new Promise((done) => proxy.close(done));
      await database.drop();
    }
  });
});
