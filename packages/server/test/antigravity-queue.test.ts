/** The queue Antigravity's hooks hand their work to: every message is sent once and in order, and a helper that was killed stops nobody. */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { eventually, startFakeServer } from "@uketsugi/testkit";
import { expect, test } from "vitest";
import {
  TOKEN,
  config,
  drained,
  given,
  hook,
  line,
  openScene,
  reads,
  setup,
} from "./support/antigravity-hook.ts";

openScene();

test("hooks that overlap are sent once each and in the order they ran, however long the server takes over each", async () => {
  const stand = await startFakeServer(async () => {
    await new Promise((resolve) => setTimeout(resolve, 150));
    return reads();
  });
  const on = await setup((url) => config(url, `Bearer ${TOKEN}`), stand);
  try {
    // Sixteen hooks end before the first has been answered: the helpers they leave wait on one another.
    for (let session = 0; session < 8; session++) {
      await hook("SessionStart", on, given("SessionStart", on.file));
      await hook("Stop", on, given("Stop", on.file));
    }
    await eventually(() => expect(stand.received.length).toBeGreaterThanOrEqual(24));
    await drained(on);
    // A start is heard before the turn's end, or the turn's request is not sent: the flag the start leaves is what lets it go.
    expect(stand.received.map((one) => line(one).body["hook_event_name"] ?? "GET")).toEqual(
      Array.from({ length: 8 }, () => ["GET", "UserPromptSubmit", "Stop"]).flat(),
    );
  } finally {
    await stand.close();
  }
}, 60_000);

test("a helper killed in the middle of its send does not stop the next hook's message", async () => {
  const stand = await startFakeServer(async (heard) => {
    if (heard.path === "/api/connect") await new Promise((resolve) => setTimeout(resolve, 20_000));
    return reads();
  });
  const on = await setup((url) => config(url, `Bearer ${TOKEN}`), stand);
  try {
    const start = await hook("SessionStart", on, given("SessionStart", on.file));
    await eventually(() => expect(stand.received.length).toBe(1));
    process.kill(-start.pid, "SIGKILL");
    const killed = Date.now();
    await hook("Stop", on, given("Stop", on.file));
    await eventually(() =>
      expect(stand.received.map((one) => line(one).body["hook_event_name"])).toContain("Stop"),
    );
    expect(Date.now() - killed).toBeLessThan(5000);
    await drained(on);
  } finally {
    await stand.close();
  }
}, 60_000);

/** A ticket a dead hook or a helper left at the head of the queue, with the process number (or none) it holds. */
async function leftover(data: string, pid?: number) {
  const ticket = join(data, "queue", "1000000001");
  await mkdir(ticket, { recursive: true });
  if (pid !== undefined) await writeFile(join(ticket, "pid"), String(pid));
}

/** What a Stop sent behind the leftover ticket does: the time from the hook to the server's hearing it. */
async function behind(left: (data: string) => Promise<void>): Promise<number> {
  const stand = await startFakeServer(reads);
  const on = await setup((url) => config(url, `Bearer ${TOKEN}`), stand);
  try {
    await left(on.data);
    const began = Date.now();
    await hook("Stop", on, given("Stop", on.file));
    await eventually(() =>
      expect(stand.received.map((one) => line(one).body["hook_event_name"])).toContain("Stop"),
    );
    const took = Date.now() - began;
    await drained(on);
    return took;
  } finally {
    await stand.close();
  }
}

test("a ticket left by a helper that was killed, whose process number is a living process's now, stops the next message for thirty seconds and no longer", async () => {
  const took = await behind((data) => leftover(data, process.pid));
  expect(took).toBeGreaterThan(20_000);
  expect(took).toBeLessThan(45_000);
}, 60_000);

test("a ticket left by a hook killed before it wrote its process number stops the next message for a few seconds", async () => {
  const took = await behind((data) => leftover(data));
  expect(took).toBeLessThan(12_000);
}, 60_000);
