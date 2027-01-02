/** The queue Antigravity's hooks hand their work to: every message is sent once and in order, and a helper that was killed stops nobody. */
import { appendFile, chmod, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { eventually, startFakeServer, type Heard } from "@uketsugi/testkit";
import { expect, test } from "vitest";
import {
  ANSWERED,
  EARLIER,
  TOKEN,
  config,
  drained,
  given,
  hook,
  line,
  openScene,
  reads,
  setup,
  type Setup,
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

const step = (n: number, type: string, more: object) =>
  JSON.stringify({ step_index: n, source: "MODEL", type, status: "DONE", ...more }) + "\n";

/** The Stop of the turn, handed over while `hold` keeps the queue; what the server hears of it once `then` has been done. */
async function stopHeard(
  transcript: (file: string) => Promise<void>,
  then: (on: Setup) => Promise<void>,
) {
  const stand = await startFakeServer(reads);
  const on = await setup((url) => config(url, `Bearer ${TOKEN}`), stand);
  try {
    await transcript(on.file);
    // A live process's ticket at the head: the turn's process waits for it, as it does behind an earlier message.
    await leftover(on.data, process.pid);
    await hook("Stop", on, given("Stop", on.file));
    await then(on);
    await eventually(() =>
      expect(stand.received.map((one) => line(one).body["hook_event_name"])).toContain("Stop"),
    );
    await drained(on);
    return line(
      stand.received.find((one) => line(one).body["hook_event_name"] === "Stop") as Heard,
    );
  } finally {
    await stand.close();
  }
}

test("what a turn sends is what its hook read, though the conversation goes on before the process that sends it starts", async () => {
  const sent = await stopHeard(
    async () => undefined,
    async (on) => {
      // Antigravity writes the next prompt into the transcript as soon as it has it.
      await appendFile(
        on.file,
        step(6, "USER_INPUT", { content: "<USER_REQUEST>\nnext\n</USER_REQUEST>" }),
      );
      await rm(join(on.data, "queue", "1000000001"), { recursive: true });
    },
  );
  expect(sent.body["last_assistant_message"]).toBe(ANSWERED);
});

test("a very long answer is sent whole: nothing of it is in a command line or the environment", async () => {
  const long = "word ".repeat(400_000);
  const sent = await stopHeard(
    (file) =>
      writeFile(
        file,
        step(0, "USER_INPUT", { content: "<USER_REQUEST>\nx\n</USER_REQUEST>" }) +
          step(1, "PLANNER_RESPONSE", { model: "m", content: long }),
      ),
    (on) => rm(join(on.data, "queue", "1000000001"), { recursive: true }),
  );
  expect(sent.body["last_assistant_message"]).toBe(long);
});

test("the answer is found where the last prompt lies far back, behind steps that are larger than the piece read first", async () => {
  const sent = await stopHeard(
    (file) =>
      writeFile(
        file,
        step(0, "USER_INPUT", { content: "<USER_REQUEST>\nfirst\n</USER_REQUEST>" }) +
          step(1, "PLANNER_RESPONSE", { model: "m", content: EARLIER }) +
          step(2, "USER_INPUT", { content: "<USER_REQUEST>\nsecond\n</USER_REQUEST>" }) +
          step(3, "GENERIC", { content: "x".repeat(3_000_000) }) +
          step(4, "PLANNER_RESPONSE", { model: "m", content: ANSWERED }),
      ),
    (on) => rm(join(on.data, "queue", "1000000001"), { recursive: true }),
  );
  expect(sent.body["last_assistant_message"]).toBe(ANSWERED);
}, 60_000);

test("a hook hands its turn over without a wait where no earlier message is waiting", async () => {
  const stand = await startFakeServer(reads);
  const on = await setup((url) => config(url, `Bearer ${TOKEN}`), stand);
  try {
    // A `sleep` that says it was asked for: the process that sends waits with nothing else.
    const bin = join(on.tmp, "bin");
    const asked = join(on.tmp, "sleeps");
    await mkdir(bin);
    await writeFile(join(bin, "sleep"), `#!/bin/sh\necho "$@" >>${asked}\nexec /bin/sleep "$@"\n`);
    await chmod(join(bin, "sleep"), 0o755);
    const environment = { PATH: `${bin}:${process.env["PATH"] ?? ""}` };
    for (let turn = 0; turn < 6; turn++) {
      await hook("SessionStart", on, given("SessionStart", on.file), environment);
      await drained(on);
      await hook("Stop", on, given("Stop", on.file), environment);
      await drained(on);
    }
    expect(await readFile(asked, "utf8").catch(() => "")).toBe("");
  } finally {
    await stand.close();
  }
});
