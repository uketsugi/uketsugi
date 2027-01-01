import http from "node:http";
import net from "node:net";
import { closedAfterEach } from "@uketsugi/testkit";
import { expect, test, vi } from "vitest";
import { watchConnections } from "../src/draining.ts";
import { listenStarting } from "../src/index.ts";

/** A stop lets the calls the server has begun finish, and takes no new ones. */
const closing = closedAfterEach();

test("a call begun when the listener is told to close is answered, and a later connection is refused", async () => {
  const listener = await listenStarting({
    port: 0,
    hostKey: "k",
    state: () => ({ status: "starting" }),
  });
  closing.push(() => listener.close().catch(() => undefined));
  let begun = (): void => undefined;
  const hasBegun = new Promise<void>((resolve) => (begun = resolve));
  listener.serveWith(async () => {
    begun();
    await new Promise((resolve) => setTimeout(resolve, 400));
    return new Response("done");
  });

  const call = fetch(`${listener.url}/slow`, { method: "POST", body: "{}" });
  await hasBegun;
  const closed = listener.close();

  const answer = await call;
  expect(await answer.text()).toBe("done");
  // It ends its connection, so that the caller's next call is not taken by a server on its way out.
  expect(answer.headers.get("connection")).toBe("close");
  await closed;
  await expect(fetch(`${listener.url}/slow`)).rejects.toThrow();
});

/** A node server on a free port whose stop is the one under test, with its own times. */
async function served(handler: http.RequestListener, times: { quiet: number; bound: number }) {
  const node = http.createServer(handler);
  await new Promise<void>((done) => node.listen(0, "127.0.0.1", done));
  const watching = watchConnections(node, times);
  const port = (node.address() as { port: number }).port;
  closing.push(async () => {
    node.closeAllConnections();
    await new Promise<void>((done) => node.close(() => done()));
  });
  return { port, close: () => watching.close() };
}

/** A connection that has sent `bytes` and is waiting. */
async function sent(port: number, bytes: string): Promise<net.Socket> {
  const socket = net.connect(port, "127.0.0.1");
  await new Promise((done) => socket.once("connect", done));
  socket.on("error", () => undefined);
  if (bytes !== "") socket.write(bytes);
  return socket;
}

const slow = (_request: http.IncomingMessage, response: http.ServerResponse): void => {
  setTimeout(() => response.end("done"), 600);
};

test("a connection that has sent nothing, or half a request, holds the stop for a moment and no more", async () => {
  const { port, close } = await served(() => undefined, { quiet: 200, bound: 10_000 });
  await sent(port, "");
  await sent(port, "POST / HTTP/1.1\r\nHost: x\r\nContent-Length: 10\r\n\r\nabc");
  await sent(port, "GET / HTT");

  const began = Date.now();
  await close();

  expect(Date.now() - began).toBeLessThan(1500);
});

test("a request being answered is let finish when its connection has been quiet longer than the moment", async () => {
  const { port, close } = await served(slow, { quiet: 100, bound: 10_000 });
  const call = fetch(`http://127.0.0.1:${port}/`);
  await new Promise((done) => setTimeout(done, 50));
  const closed = close();

  expect(await (await call).text()).toBe("done");
  await closed;
});

test("a call that never ends is cut at the bound, and the stop ends", async () => {
  const { port, close } = await served(() => undefined, { quiet: 100, bound: 400 });
  const call = fetch(`http://127.0.0.1:${port}/`).catch(() => "cut");
  await new Promise((done) => setTimeout(done, 50));

  const began = Date.now();
  await close();

  expect(await call).toBe("cut");
  expect(Date.now() - began).toBeGreaterThanOrEqual(350);
  expect(Date.now() - began).toBeLessThan(2000);
});

test("a body that is still arriving is not cut, however slowly, while bytes keep coming", async () => {
  const { port, close } = await served(
    (request, response) => {
      request.resume();
      request.once("end", () => response.end("done"));
    },
    { quiet: 250, bound: 10_000 },
  );
  const socket = await sent(port, "POST / HTTP/1.1\r\nHost: x\r\nContent-Length: 10\r\n\r\n");
  let answer = "";
  socket.on("data", (chunk) => (answer += String(chunk)));
  const closed = close();
  for (let i = 0; i < 10; i++) {
    socket.write("x");
    await new Promise((done) => setTimeout(done, 120));
  }
  await closed;

  expect(answer).toContain("done");
});

test("a connection that has had its answer holds nothing: the stop does not wait for it to time out", async () => {
  const { port, close } = await served((_request, response) => response.end("ok"), {
    quiet: 200,
    bound: 10_000,
  });
  const agent = new http.Agent({ keepAlive: true });
  closing.push(async () => agent.destroy());
  await new Promise<void>((done) =>
    http.get({ port, host: "127.0.0.1", agent }, (response) => {
      response.resume();
      response.once("end", done);
    }),
  );

  const began = Date.now();
  await close();

  expect(Date.now() - began).toBeLessThan(1500);
});

test("two requests on one connection are both answered, the second after the first has ended", async () => {
  let n = 0;
  const { port, close } = await served(
    (_request, response) => {
      const mine = ++n;
      setTimeout(() => response.end(`answer${mine}`), mine === 1 ? 100 : 900);
    },
    { quiet: 250, bound: 10_000 },
  );
  const socket = await sent(port, "");
  let got = "";
  socket.on("data", (chunk) => (got += String(chunk)));
  socket.write("GET /a HTTP/1.1\r\nHost: x\r\n\r\nGET /b HTTP/1.1\r\nHost: x\r\n\r\n");
  await new Promise((done) => setTimeout(done, 50));

  await close();

  expect(got).toContain("answer1");
  expect(got).toContain("answer2");
});

test("a connection that was answered and then began another request, and stalled, holds the stop for a moment and no more", async () => {
  const { port, close } = await served((_request, response) => response.end("ok"), {
    quiet: 200,
    bound: 10_000,
  });
  const socket = await sent(port, "GET / HTTP/1.1\r\nHost: x\r\n\r\n");
  await new Promise((done) => socket.once("data", done));
  socket.write("POST / HTTP/1.1\r\nHo");
  await new Promise((done) => setTimeout(done, 50));

  const began = Date.now();
  await close();

  expect(Date.now() - began).toBeLessThan(1500);
});

/**
 * A client that reuses a connection the server has just closed loses the call (Go's transport
 * reuses one until its own 90 s are up, Python's http.client until it fails), so the server holds
 * an idle connection longer than the clients do. Node says how long in the `Keep-Alive` header,
 * which the test reads instead of waiting out the time.
 */
test("the server keeps an idle connection longer than its clients and a proxy do (90 s and 120 s), and for a bounded time", async () => {
  const listener = await listenStarting({
    port: 0,
    hostKey: "k",
    state: () => ({ status: "starting" }),
  });
  closing.push(() => listener.close().catch(() => undefined));
  listener.serveWith(async () => new Response("done"));

  const answer = await fetch(`${listener.url}/x`, { method: "POST", body: "{}" });
  const seconds = Number(/timeout=(\d+)/.exec(answer.headers.get("keep-alive") ?? "")?.[1]);
  expect(seconds).toBeGreaterThan(120);
  expect(seconds).toBeLessThanOrEqual(300);
});

test("what a stop cuts at the bound is told in the log, with how many", async () => {
  const node = http.createServer(() => undefined);
  await new Promise<void>((done) => node.listen(0, "127.0.0.1", done));
  const cut = vi.fn();
  const watching = watchConnections(node, { quiet: 100, bound: 300 }, cut);
  const call = fetch(`http://127.0.0.1:${(node.address() as net.AddressInfo).port}/`).catch(
    () => "cut",
  );
  await new Promise((done) => setTimeout(done, 50));

  await watching.close();

  expect(await call).toBe("cut");
  expect(cut).toHaveBeenCalledExactlyOnceWith(1);
});
