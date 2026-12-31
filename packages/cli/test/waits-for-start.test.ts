/**
 * `ukt doctor` and `ukt setup` on a slow machine: a server that shows it is starting is waited
 * for, and the verb then says what it finds, not that the server was not ready. The server is the
 * real one, behind a stand-in that says "starting" until the test lets it through.
 */
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, test } from "vitest";
import { doctor } from "../src/doctor.ts";
import { readRecord, resolveHome, writeRecord } from "../src/home.ts";
import { serve } from "../src/serve.ts";
import { setup } from "../src/setup.ts";
import { fakeIo, tempDir } from "./support.ts";

const closing: (() => unknown)[] = [];
afterEach(async () => {
  for (const close of closing.splice(0).reverse()) await close();
});

/** A server that has opened its store, and a stand-in at the address its record now names, that is starting while `held.starting`. */
async function behindStarting() {
  const dataDir = join(await tempDir(), "data");
  const real = await serve(fakeIo(), { dataDir, host: "127.0.0.1", port: "0" }, {});
  closing.push(() => real.close());
  const home = resolveHome(dataDir, {});
  const realUrl = String(real.report.data["url"]);
  const held = { starting: true, asked: 0, late: 0 };
  const stand: Server = createServer((request, response) => {
    const path = request.url ?? "/";
    if (held.starting && !path.startsWith("/api/host-proof")) {
      held.asked += 1;
      const body =
        path === "/healthz"
          ? { status: "starting" }
          : {
              error: {
                what: "Uketsugi is starting.",
                meaning: "It is listening.",
                next: "Try again in a few seconds.",
              },
            };
      response.writeHead(503, { "content-type": "application/json" }).end(JSON.stringify(body));
      return;
    }
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    // A machine under load: the proof comes late.
    const late = path.startsWith("/api/host-proof") ? held.late : 0;
    request.on("end", () =>
      setTimeout(() => {
        const sent = new Headers();
        for (const [name, value] of Object.entries(request.headers))
          if (name !== "host" && typeof value === "string") sent.set(name, value);
        const body =
          request.method === "GET" || request.method === "HEAD" ? undefined : Buffer.concat(chunks);
        void fetch(new URL(path, realUrl), { method: request.method, headers: sent, body }).then(
          async (answer) => {
            response.writeHead(answer.status, {
              "content-type": answer.headers.get("content-type") ?? "text/plain",
            });
            response.end(Buffer.from(await answer.arrayBuffer()));
          },
        );
      }, late),
    );
  }).listen(0, "127.0.0.1");
  await once(stand, "listening");
  closing.push(() => new Promise((done) => stand.close(done)));
  const record = await readRecord(home);
  const port = (stand.address() as AddressInfo).port;
  await writeRecord(home, { ...record, url: `http://127.0.0.1:${port}` });
  return { home, dataDir, held, port };
}

describe("a server that is starting", () => {
  test("ukt doctor waits for it for as long as it says so, then reports it as it is", async () => {
    const { dataDir, held } = await behindStarting();
    const io = fakeIo();
    const begun = Date.now();
    setTimeout(() => (held.starting = false), 1_500);

    const report = await doctor(io, { dataDir, llm: false }, {});

    const findings = report.data["findings"] as { check: string; state: string; detail: string }[];
    expect(Date.now() - begun).toBeGreaterThanOrEqual(1_400);
    expect(findings.find((found) => found.check === "server")).toMatchObject({ state: "ok" });
    expect(findings.find((found) => found.check === "store")).toMatchObject({ state: "ok" });
    expect(io.errLines.join("\n")).toContain("The server is opening its store; waiting for it");
  });

  test("ukt setup waits for it, and then says what the server answers", async () => {
    const { dataDir, held, port } = await behindStarting();
    const begun = Date.now();
    setTimeout(() => (held.starting = false), 1_500);

    const report = await setup(
      fakeIo(),
      { dataDir, service: false, model: false, yes: true, host: "127.0.0.1", port: String(port) },
      {},
    );

    expect(Date.now() - begun).toBeGreaterThanOrEqual(1_400);
    expect(report.lines.join("\n")).toContain("answers, lists its tools as a harness sees them");
    expect(report.failure).toBeUndefined();
  });

  test("ukt setup and ukt doctor do not give up on a server that answers some seconds late", async () => {
    const { dataDir, held, port } = await behindStarting();
    held.starting = false;
    held.late = 4_000;

    // Side by side: each verb waits as long as the other.
    const [report, checked] = await Promise.all([
      setup(
        fakeIo(),
        { dataDir, service: false, model: false, yes: true, host: "127.0.0.1", port: String(port) },
        {},
      ),
      doctor(fakeIo(), { dataDir, llm: false }, {}),
    ]);

    expect(report.lines.join("\n")).toContain("answers, lists its tools as a harness sees them");
    expect(
      (checked.data["findings"] as { check: string; state: string }[]).find(
        (found) => found.check === "server",
      ),
    ).toMatchObject({ state: "ok" });
  });
});
