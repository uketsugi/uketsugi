/** `ukt doctor` does not look at the built-in port for a server it was never told of. */
import { createServer } from "node:http";
import { DEFAULT_PORT } from "@uketsugi/server";
import type * as Server from "@uketsugi/server";
import { expect, test, vi } from "vitest";
import { doctor, type Finding } from "../src/doctor.ts";
import type { Report } from "../src/report.ts";
import { fakeIo, tempDir } from "./support.ts";

// The built-in port is where a person's own server may answer: here it is a free one, and
// the program on it stands for that server.
vi.mock("@uketsugi/server", async (original) => ({
  ...(await original<typeof Server>()),
  DEFAULT_PORT: await (await import("./support.ts")).unusedPort(),
}));

const serverOf = (report: Report) =>
  (report.data["findings"] as Finding[]).find((finding) => finding.check === "server");

test("a data directory that says no port is not taken to listen on the built-in one: what answers there is not looked at", async () => {
  const dataDir = await tempDir();
  let asked = 0;
  const other = createServer((_request, response) => {
    asked += 1;
    response.end("another server of this machine");
  });
  await new Promise<void>((listening) => other.listen(DEFAULT_PORT, "127.0.0.1", listening));

  const report = await doctor(fakeIo(), { dataDir }, {});
  other.close();

  expect(serverOf(report)).toMatchObject({ state: "fail", detail: "not running" });
  expect(asked).toBe(0);
});
