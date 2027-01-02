/**
 * What the script a hook runs does at a session's start when the server cannot serve it: it tells
 * the agent, beside its person, that memory is not reachable and why; and the note it keeps of
 * whether a model reads this person's sessions is not one another session's hook can remove.
 */
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readdir, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { startFakeServer, type FakeServer } from "@uketsugi/testkit";
import { afterAll, beforeAll, expect, test } from "vitest";

const SCRIPT = fileURLToPath(new URL("../plugins/claude-code/hooks/to-server.sh", import.meta.url));
let work = "";
let stand: FakeServer;
let answer: { status: number; body: string; headers?: Record<string, string> } = {
  status: 200,
  body: "{}",
};

beforeAll(async () => {
  work = await mkdtemp(join(tmpdir(), "hook-says-why-"));
  stand = await startFakeServer(() => answer);
});
afterAll(async () => {
  await stand.close();
  await rm(work, { recursive: true, force: true });
});

/** A session's start: the script run as Claude Code runs it, against `url`, keeping its notes in `data`. */
function start(url: string, data: string, running?: (pid: number) => void) {
  return new Promise<string>((resolve, reject) => {
    const child = spawn("/bin/sh", [SCRIPT, "SessionStart"], {
      env: {
        PATH: process.env["PATH"],
        HOME: work,
        CLAUDE_PLUGIN_DATA: data,
        CLAUDE_PROJECT_DIR: work,
        CLAUDE_PLUGIN_OPTION_URL: url,
        CLAUDE_PLUGIN_OPTION_TOKEN: "ukt_test_token",
      },
      stdio: ["pipe", "pipe", "inherit"],
    });
    let out = "";
    if (child.pid !== undefined) running?.(child.pid);
    child.stdout.on("data", (chunk: Buffer) => (out += chunk.toString("utf8")));
    child.on("error", reject);
    child.on("close", () => resolve(out));
    child.stdin.end("{}");
  });
}

const context = (text: string) =>
  JSON.stringify({
    hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: text },
  });
const toAgent = (out: string) =>
  (JSON.parse(out) as { hookSpecificOutput?: { hookEventName: string; additionalContext: string } })
    .hookSpecificOutput;

test("tells the agent too, beside its person, that memory is not reachable and why, in each case it tells the person, and only then", async () => {
  const data = join(work, "why");
  answer = { status: 401, body: '{"error":{"code":"unauthorized"}}' };
  const refused = await start(stand.url, data);
  expect(toAgent(refused)?.hookEventName).toBe("SessionStart");
  expect(toAgent(refused)?.additionalContext).toMatch(/not reachable.*refused the token/);
  expect((JSON.parse(refused) as { systemMessage: string }).systemMessage).toMatch(/refused/);
  answer = { status: 403, body: "{}" };
  expect(toAgent(await start(stand.url, data))?.additionalContext).toMatch(/refused the token/);
  answer = { status: 500, body: "no" };
  expect(toAgent(await start(stand.url, data))?.additionalContext).toMatch(/error \(HTTP 500\)/);
  expect(toAgent(await start("http://127.0.0.1:9", data))?.additionalContext).toMatch(
    /not reachable.*could not be reached/,
  );
  answer = { status: 503, body: "{}" };
  const late = await start(stand.url, data);
  expect(toAgent(late)?.additionalContext).toMatch(/not reachable.*still starting/);
  // One line of JSON, as the harness reads it, and short: it is paid for only where it happens.
  expect(late.trimEnd().split("\n")).toHaveLength(1);
  expect(toAgent(late)?.additionalContext.length).toBeLessThan(400);
  // Where the server answered, the agent is told only what the server said.
  answer = { status: 200, body: context("The block.") };
  expect(toAgent(await start(stand.url, data))?.additionalContext).toBe("The block.");
}, 30_000);

test("its note that a model may read is kept under a name no other session's can be, so that a neighbour with the same process number cannot remove it", async () => {
  const data = join(work, "note");
  const reading = { "X-Uketsugi-Reading": "true" };
  answer = { status: 200, body: context("The block."), headers: reading };
  await start(stand.url, data);
  const notes = () => readdir(data).then((names) => names.filter((n) => n.startsWith("reading-")));
  expect(await notes()).toHaveLength(1);
  stand.answerWith(async () => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    return answer;
  });
  let neighbour: Promise<void> = Promise.resolve();
  try {
    await start(stand.url, data, (pid) => {
      // A session with the same process number, in another container, ends and removes its own file of that name.
      neighbour = new Promise((resolve) =>
        setTimeout(() => void rm(join(data, `headers.${pid}`), { force: true }).then(resolve), 600),
      );
    });
    await neighbour;
  } finally {
    stand.answerWith(() => answer);
  }
  expect(await notes()).toHaveLength(1);
  expect((await readdir(data)).filter((name) => name.startsWith("headers."))).toEqual([]);
}, 30_000);

test("a start clears the headers files that starts killed at the hook's time limit left, and not those of a start still running", async () => {
  const data = join(work, "killed");
  await mkdir(data, { recursive: true });
  const old = join(data, "headers.Xa1B2c");
  const fresh = join(data, "headers.Yd3E4f");
  await Promise.all([writeFile(old, ""), writeFile(fresh, "")]);
  const twoHoursAgo = new Date(Date.now() - 2 * 3600 * 1000);
  await utimes(old, twoHoursAgo, twoHoursAgo);
  answer = { status: 200, body: context("The block.") };
  await start(stand.url, data);
  expect(await readdir(data)).toEqual(["headers.Yd3E4f"]);
});
