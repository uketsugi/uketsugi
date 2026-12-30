/** A server that has not opened its store yet is a server that runs. */
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { resolveHome } from "../src/home.ts";
import { servingNow } from "../src/server-client.ts";
import { tempDir } from "./support.ts";

describe("the server a record names", () => {
  /** A listener that answers every route as ours does while its store opens, or as anything else does. */
  async function listener(status: number, body: unknown) {
    const server = createServer((_request, response) =>
      response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body)),
    ).listen(0, "127.0.0.1");
    await once(server, "listening");
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const dataDir = join(await tempDir(), "data");
    await mkdir(dataDir);
    await writeFile(join(dataDir, "server.json"), JSON.stringify({ url }));
    return { home: resolveHome(dataDir, {}), url, close: () => server.close() };
  }

  test("is found while it starts, which it says in our own error's shape, and not when it is something else", async () => {
    const starting = await listener(503, {
      error: { what: "Uketsugi is starting.", meaning: "It is listening.", next: "Try again." },
    });
    const other = await listener(503, "Service Unavailable");
    const missing = await listener(404, { message: "no such page" });

    expect(await servingNow(starting.home)).toEqual({ url: starting.url });
    expect(await servingNow(other.home)).toBeNull();
    expect(await servingNow(missing.home)).toBeNull();
    for (const each of [starting, other, missing]) each.close();
  });
});
