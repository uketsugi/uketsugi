/**
 * Distilling is on as installed: the Claude Code plugin's own script, run as Claude Code runs it,
 * against a real server. With a model named, what the person typed and the agent answered is read
 * and facts are stored with no option touched; with none, nothing of a prompt leaves the machine;
 * with the one switch off, no turn is sent. In both the agent's last message still goes, and is kept
 * as the session's closing note, which is what a person is told (`TURN_OFF`).
 */
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { eventually } from "@uketsugi/testkit";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { candidate, FOUND, scripted } from "./digest-world.ts";
import { startServer, TOKEN, type RunningServer } from "./running-server.ts";

const SCRIPT = fileURLToPath(
  new URL("../../server/plugins/claude-code/hooks/to-server.sh", import.meta.url),
);
const ASKED = "Why do webhooks arrive twice? My password for the staging queue is hunter22.";

describe("the plugin's script and a server, with no option touched", () => {
  let work = "";
  let proxy: Server;
  /** The hook requests that reached the server, by what the hook said. */
  const arrived: { event: string; capture: string }[] = [];
  let server: RunningServer | null = null;
  let proxied = "";

  beforeAll(async () => {
    work = await mkdtemp(join(tmpdir(), "uketsugi-distill-"));
    await mkdir(join(work, "repo"));
    await run("git", ["init", "-q", join(work, "repo")]);
    await run("git", [
      "-C",
      join(work, "repo"),
      "remote",
      "add",
      "origin",
      "https://github.com/acme/distill.git",
    ]);
    // Whatever reaches the server passes here first, so that what arrives can be looked at.
    proxy = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => {
        const body = Buffer.concat(chunks);
        if (req.url?.startsWith("/api/hooks/")) {
          const event = (JSON.parse(body.toString("utf8")) as { hook_event_name: string })
            .hook_event_name;
          arrived.push({ event, capture: String(req.headers["x-uketsugi-capture"] ?? "") });
        }
        const headers = Object.fromEntries(
          Object.entries(req.headers).filter(([, v]) => typeof v === "string"),
        ) as Record<string, string>;
        delete headers["host"];
        void fetch(`${server?.url}${req.url}`, { method: req.method, headers, body }).then(
          async (answer) => {
            res.writeHead(answer.status, Object.fromEntries(answer.headers));
            res.end(Buffer.from(await answer.arrayBuffer()));
          },
        );
      });
    });
    await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", resolve));
    proxied = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    proxy.closeAllConnections();
    await new Promise((resolve) => proxy.close(resolve));
    await rm(work, { recursive: true, force: true });
  });

  /** One hook as Claude Code runs it: its input on standard input, the plugin's options in the environment. */
  function hook(event: string, input: object, capture?: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const child = spawn(
        "/bin/sh",
        [SCRIPT, ...(event === "SessionStart" || event === "UserPromptSubmit" ? [event] : [])],
        {
          env: {
            PATH: process.env["PATH"],
            HOME: work,
            CLAUDE_PLUGIN_DATA: join(work, "data"),
            CLAUDE_PROJECT_DIR: join(work, "repo"),
            CLAUDE_PLUGIN_OPTION_URL: proxied,
            CLAUDE_PLUGIN_OPTION_TOKEN: TOKEN,
            ...(capture === undefined ? {} : { CLAUDE_PLUGIN_OPTION_CAPTURE: capture }),
          },
          stdio: ["pipe", "pipe", "inherit"],
        },
      );
      let out = "";
      child.stdout.on("data", (chunk: Buffer) => (out += chunk.toString("utf8")));
      child.on("error", reject);
      child.on("close", () => resolve(out));
      child.stdin.on("error", () => undefined);
      child.stdin.end(JSON.stringify({ hook_event_name: event, session_id: "c-1", ...input }));
    });
  }

  /** A whole session, as Claude Code's hooks tell it. */
  async function session(capture?: string, answered = FOUND) {
    await hook("SessionStart", {}, capture);
    await hook("UserPromptSubmit", { prompt: ASKED }, capture);
    await hook("Stop", { last_assistant_message: answered }, capture);
    await hook("SessionEnd", {}, capture);
  }

  /** The closing note the person's latest session is listed with. */
  async function latestNote(from: RunningServer) {
    const headers = { authorization: `Bearer ${TOKEN}` };
    const answer = await fetch(`${from.url}/api/notes`, { headers });
    const { notes } = (await answer.json()) as { notes: { note: { text: string } }[] };
    return notes[0]?.note.text;
  }

  /** What arrived after the session began: a start is sent before it learns what the server says. */
  const afterStart = () => arrived.filter((hit) => hit.event !== "SessionStart");
  const prompts = () => arrived.filter((hit) => hit.event === "UserPromptSubmit");

  test("a server with a model reads what the person typed and what the agent answered, and stores facts from it", async () => {
    const runner = scripted({
      extract: ({ said }) => ({
        facts: JSON.stringify(said).includes("hunter22")
          ? [candidate("Webhook retries live in the queue", ["src/queue/retry.ts"])]
          : [],
      }),
    });
    server = await startServer(runner);
    try {
      arrived.length = 0;
      await session();
      expect(prompts()).toHaveLength(1);
      expect(arrived.filter((hit) => hit.event === "Stop")).toMatchObject([{ capture: "true" }]);
      await eventually(() => expect(runner.askedFor("digest.extract")).toHaveLength(1));
      const [read] = runner.askedFor("digest.extract");
      const { said } = JSON.parse(read?.material ?? "") as {
        said: { request: string; answer: string }[];
      };
      expect(said).toHaveLength(1);
      expect(said[0]?.request).toContain("Why do webhooks arrive twice?");
      expect(said[0]?.answer).toBe(FOUND);
      const client = await server.connect("claude-code");
      await eventually(async () => {
        const found = await client.callTool("search_facts", {
          query: "webhook retries queue",
          project: "github.com/acme/distill",
        });
        expect(JSON.stringify(found.structuredContent)).toContain(
          "Webhook retries live in the queue",
        );
      });

      // The one switch: a session of a person who turned it off sends no turn, and the model reads
      // only what it read before this change.
      arrived.length = 0;
      await session("false", "Said with the switch off.");
      expect(prompts()).toHaveLength(0);
      expect(afterStart().every((hit) => hit.capture === "")).toBe(true);
      expect(await latestNote(server)).toBe("Said with the switch off.");
    } finally {
      await server.close();
    }
  });

  test("a server with no model is sent no turn: no prompt, and no word that turns are sent", async () => {
    server = await startServer();
    try {
      arrived.length = 0;
      await session();
      expect(arrived.map((hit) => hit.event)).toEqual(["SessionStart", "Stop", "SessionEnd"]);
      expect(afterStart().every((hit) => hit.capture === "")).toBe(true);
      expect(await latestNote(server)).toBe(FOUND);
    } finally {
      await server.close();
    }
  });
});

function run(command: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    spawn(command, args, { stdio: "ignore" }).on("close", (code) =>
      code === 0 ? resolve() : reject(new Error(`${command} ${code}`)),
    );
  });
}
