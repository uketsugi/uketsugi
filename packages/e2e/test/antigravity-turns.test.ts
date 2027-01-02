/**
 * Antigravity's plugin, as Antigravity runs it, against a real server with a stand-in model: a person
 * who asked for nothing to be stored has a fact come out of the conversation. The hooks are the shipped
 * script's, given what Antigravity 1.5.11 gives them and a transcript of its layout; the calls are the
 * client's own, which name the conversation in the same id (`antigravity.google/conversation_id`).
 */
import { execFileSync, spawn } from "node:child_process";
import { readdirSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { eventually } from "@uketsugi/testkit";
import { SESSION_IDLE_MS } from "@uketsugi/core";
import { afterAll, beforeAll, expect, test } from "vitest";
import { candidate, scripted } from "./digest-world.ts";
import { startServer, TOKEN } from "./running-server.ts";

const SCRIPT = fileURLToPath(
  new URL("../../server/plugins/antigravity/hooks/from-antigravity.sh", import.meta.url),
);
const CONVERSATION = "157b94ac-e810-4f83-9802-c20a17c60c6e";
const PROJECT = "github.com/acme/turns";
const TYPED =
  "We settled it: the queue is Postgres 16 with SKIP LOCKED (src/queue/claim.ts:9). Anyway, why is CI red?";
const ANSWERED = "CI is red because the lockfile changed: see pnpm-lock.yaml:12.";

let work = "";
const git = (...args: string[]) => execFileSync("git", args, { stdio: "ignore" });
beforeAll(async () => {
  work = await mkdtemp(join(tmpdir(), "uketsugi-antigravity-"));
  await mkdir(join(work, "repo"));
  await mkdir(join(work, "home/.gemini/config"), { recursive: true });
  git("init", "-q", join(work, "repo"));
  git("-C", join(work, "repo"), "remote", "add", "origin", `https://${PROJECT}.git`);
});
afterAll(() => rm(work, { recursive: true, force: true }));

/** One hook, as Antigravity runs it: its input on standard input, in the plugin's folder. */
function hook(event: string, input: object): Promise<void> {
  return new Promise((resolve) => {
    const child = spawn("/bin/sh", [SCRIPT, event], {
      env: {
        PATH: process.env["PATH"],
        HOME: join(work, "home"),
        PLUGIN_DATA: join(work, "data"),
      },
      stdio: ["pipe", "ignore", "ignore"],
    });
    child.on("close", () => resolve());
    child.stdin.end(JSON.stringify(input));
  });
}

test("a fact comes out of a conversation in which nobody asked for anything to be stored, as it does for the other harnesses", async () => {
  const runner = scripted({
    extract: ({ said }) =>
      JSON.stringify(said).includes("Postgres 16")
        ? {
            facts: [candidate("The queue is Postgres 16 with SKIP LOCKED", ["src/queue/claim.ts"])],
          }
        : { facts: [] },
  });
  const server = await startServer(runner);
  try {
    await writeFile(
      join(work, "home/.gemini/config/mcp_config.json"),
      JSON.stringify(
        {
          mcpServers: {
            uketsugi: {
              disabled: false,
              headers: { Authorization: `Bearer ${TOKEN}` },
              serverUrl: `${server.url}/mcp`,
            },
          },
        },
        null,
        2,
      ),
    );
    const transcript = join(work, "transcript_full.jsonl");
    await writeFile(
      transcript,
      [
        { step_index: 0, type: "USER_INPUT", content: `<USER_REQUEST>\n${TYPED}\n</USER_REQUEST>` },
        { step_index: 1, type: "PLANNER_RESPONSE", content: ANSWERED },
      ]
        .map((step) => JSON.stringify(step))
        .join("\n"),
    );
    const given = (event: string) => ({
      conversationId: CONVERSATION,
      cwd: join(work, "repo"),
      hookEventName: event,
      lastUserInput: TYPED,
      transcriptPath: transcript,
    });

    // The session's start learns that a model reads; the agent's own call opens the session, named as Antigravity names it.
    await hook("SessionStart", given("SessionStart"));
    // The start is sent by a process of its own: its answer is in once the plugin has kept the flag that a model reads.
    await eventually(() =>
      expect(readdirSync(join(work, "data")).some((name) => name.startsWith("reading-"))).toBe(
        true,
      ),
    );
    const client = await server.connect("antigravity-client");
    const called = await client.callTool(
      "search_facts",
      { project: PROJECT, query: "ci" },
      { "antigravity.google/conversation_id": CONVERSATION },
    );
    expect(called.isError).not.toBe(true);
    await hook("Stop", given("Stop"));

    // The turn's end is sent by a process of its own: the note is there once it has arrived.
    const notes = async () => {
      const answer = await server.api("/api/notes");
      const body = (await answer.json()) as {
        notes: { session: string; client: string; note: { text: string } }[];
      };
      return body.notes;
    };
    const noted = async () => (await notes()).map((one) => one.note.text);
    await eventually(async () => expect(await noted()).toEqual([ANSWERED]));
    // The server keeps the note first and the turn's words after it, and a session is quiet from the last of them: the clock is moved once the turn's helper has its answer.
    await eventually(() => expect(readdirSync(join(work, "data", "queue"))).toEqual([]));
    // Antigravity has no end to a session: the server reads it once it has been quiet.
    server.clock.advance(SESSION_IDLE_MS + 60_000);
    await eventually(() => expect(runner.askedFor("digest.extract")).toHaveLength(1));
    const { said } = JSON.parse(runner.askedFor("digest.extract")[0]?.material ?? "") as {
      said: { request: string; answer: string }[];
    };
    expect(said).toEqual([{ request: TYPED, answer: ANSWERED }]);
    await eventually(async () => {
      const found = await client.callTool("search_facts", {
        query: "queue Postgres SKIP LOCKED",
        project: PROJECT,
      });
      expect(JSON.stringify(found.structuredContent)).toContain(
        "The queue is Postgres 16 with SKIP LOCKED",
      );
    });
    // One session, the one the agent's call opened: the turn did not open another.
    expect((await notes()).map(({ session, client }) => ({ session, client }))).toEqual([
      {
        session: (called.structuredContent as { session: string }).session,
        client: "antigravity-client",
      },
    ]);
  } finally {
    await server.close();
  }
});
