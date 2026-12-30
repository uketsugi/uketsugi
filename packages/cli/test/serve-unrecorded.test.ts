/** A server that has started and cannot write down that it has. */
import { mkdirSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { serve } from "../src/serve.ts";
import { fakeIo, tempDir, unusedPort } from "./support.ts";

describe("ukt serve where a file it writes after it has started cannot be written", () => {
  test("closes the server, so that the port is free afterwards", async () => {
    const dataDir = join(await tempDir(), "data");
    const port = await unusedPort();
    // A folder where the record of a running server goes, made once the store is open: what is there before is read first.
    const onStoreOpen = (): void => mkdirSync(join(dataDir, "server.json"));

    await expect(
      serve(fakeIo(), { dataDir, host: "127.0.0.1", port: String(port), onStoreOpen }, {}),
    ).rejects.toThrow("EISDIR");

    const taken = createServer();
    await new Promise<void>((done, fail) => {
      taken.once("error", fail);
      taken.listen(port, "127.0.0.1", done);
    });
    await new Promise((done) => taken.close(done));
  });
});
