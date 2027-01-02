/**
 * Grok's plugin holds a start hook and a turn's-end hook and nothing else: no block, address, token
 * or server, which it reads from the one the person added to Grok. Its script is the one Claude Code's
 * plugin sends with, and what it adds is tested here with a `grok` and a server of the test's own.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { generatedGrokScript } from "../scripts/generate-plugins.ts";
import {
  bin,
  FOLDER,
  listing,
  root,
  run,
  stopOf,
  TOKEN,
  useGrokStandIns,
} from "./support/grok-script.ts";
import { digestOf, filesOf } from "./support/plugin-folder.ts";
import { PLUGIN_NAME } from "../src/connect.ts";
import { GROK_PLUGIN_FOLDER, HARNESSES } from "../src/harnesses.ts";

const PLUGINS = fileURLToPath(new URL("../plugins", import.meta.url));
const MANIFEST = "plugin.json";

/**
 * Every plugin version that was released and the digest of the folder it was released with, the
 * manifest's version left out (as Codex's, `codex-plugin.test.ts`): a change to the folder takes a
 * new line here, and a new line takes a change to the folder.
 */
const RELEASED: Record<string, string> = {
  "1": "sha256:0baaf2fb63942935d55e307cebd06d6561e48f138e889f70e7b50039bef078ac",
  "2": "sha256:9edcf72ce1035e7a30943199a6c002225701d65e8d5ca820577475d6a3ec64d4",
  "3": "sha256:3b4d5b67082dcb2970a9adc261c3dd569fe66b37c74ebe8d93af739e4c6d6405",
  "4": "sha256:e3ec2bf6020ebe84e757071280c51f988f47e7323d33d518ae180391b6d084e2",
};

useGrokStandIns();

describe("Grok's plugin", () => {
  test("holds a start hook and a turn's end hook, both running its one script, and no address, token or server", () => {
    const files = filesOf(FOLDER);
    expect(Object.keys(files).toSorted()).toEqual([
      "hooks/from-grok.sh",
      "hooks/hooks.json",
      "hooks/to-server.sh",
      MANIFEST,
    ]);
    const { hooks } = JSON.parse(files["hooks/hooks.json"] ?? "{}") as {
      hooks: Record<string, { hooks: { type: string; command: string; args: string[] }[] }[]>;
    };
    expect(Object.keys(hooks).toSorted()).toEqual(["SessionStart", "Stop", "UserPromptSubmit"]);
    for (const [event, groups] of Object.entries(hooks)) {
      expect(groups).toHaveLength(1);
      expect(groups[0]?.hooks).toEqual([
        expect.objectContaining({
          type: "command",
          command: "sh",
          args: ["${CLAUDE_PLUGIN_ROOT}/hooks/from-grok.sh", event],
        }),
      ]);
    }
    // The script names no address and holds no token: both are the person's, read from Grok.
    expect(files["hooks/from-grok.sh"]).not.toMatch(/https?:\/\/(?!github\.com)|ukt_[0-9a-f]/i);
    expect(JSON.parse(files[MANIFEST] ?? "{}")).toMatchObject({ name: PLUGIN_NAME });
  });

  test("sends with the very script Claude Code's plugin does: Grok copies a plugin's folder alone, so the copy is generated and held equal", () => {
    const { path, text } = generatedGrokScript();
    expect(readFileSync(path, "utf8"), "run `pnpm generate`").toBe(text);
    expect(path).toBe(join(FOLDER, "hooks/to-server.sh"));
  });

  test("is listed by the marketplace file of the folder of plugins and by the public repository's own at its root, which name the same plugin", () => {
    type Listed = { name: string; plugins: { name: string; source: string }[] };
    const inFolder = JSON.parse(
      readFileSync(join(PLUGINS, ".grok-plugin/marketplace.json"), "utf8"),
    ) as Listed;
    expect(inFolder).toMatchObject({ plugins: [{ name: PLUGIN_NAME, source: "./grok" }] });
    const root = fileURLToPath(new URL("../../..", import.meta.url));
    const listed = JSON.parse(
      readFileSync(join(root, ".grok-plugin/marketplace.json"), "utf8"),
    ) as Listed;
    expect(listed).toMatchObject({ plugins: [{ name: PLUGIN_NAME }] });
    expect(join(root, listed.plugins[0]?.source ?? "")).toBe(FOLDER);
    expect(listed.plugins[0]?.source).toBe(`./${GROK_PLUGIN_FOLDER}`);
    // The row installs it from that marketplace, never from the folder alone.
    const plugin = HARNESSES.find(({ id }) => id === "grok")?.plugin;
    expect(plugin?.install).toContain("grok plugin marketplace add {source}");
    expect(plugin?.fromRepository?.install).toContain(
      "grok plugin marketplace add uketsugi/uketsugi",
    );
  });

  test("changes its version when its files change and not otherwise", () => {
    const version = (
      JSON.parse(readFileSync(join(FOLDER, MANIFEST), "utf8")) as { version: string }
    ).version;
    expect(RELEASED[version], `version ${version} has no line in RELEASED`).toBe(
      digestOf(filesOf(FOLDER), MANIFEST),
    );
    const digests = Object.values(RELEASED);
    expect(new Set(digests).size).toBe(digests.length);
  });
});

describe("what Grok's script sends", () => {
  test("a turn's end leaves its message on the session its transcript says it is, with the token from the variable the server was added with and never on a command line", async () => {
    const ran = await run(
      "Stop",
      await stopOf("s-1a2b", "Stopped at the retry test."),
      listing("STAND", "Bearer ${UKT_TEST_TOKEN}"),
      () => ({}),
      { UKT_TEST_TOKEN: TOKEN },
    );
    expect(ran.heard).toHaveLength(1);
    const [heard] = ran.heard;
    expect(heard?.method).toBe("POST");
    expect(heard?.path).toBe("/api/hooks/claude-code");
    expect(heard?.headers["x-uketsugi-session"]).toBe("s-1a2b");
    expect(heard?.headers["authorization"]).toBe(`Bearer ${TOKEN}`);
    expect(JSON.parse(heard?.body ?? "{}")).toMatchObject({
      hook_event_name: "Stop",
      last_assistant_message: "Stopped at the retry test.",
    });
    expect(ran.curlArguments).not.toBe("");
    expect(ran.curlArguments).not.toContain(TOKEN);
    expect(ran.out).toBe("");
  });

  test("a token typed into the server's header is sent as it stands; a server added without one is sent none", async () => {
    const literal = await run(
      "Stop",
      await stopOf("s-1a2b", "Done."),
      listing("STAND", `Bearer ${TOKEN}`),
    );
    expect(literal.heard[0]?.headers["authorization"]).toBe(`Bearer ${TOKEN}`);
    const none = await run("Stop", await stopOf("s-1a2b", "Done."), listing("STAND"));
    expect(none.heard[0]?.headers["authorization"]).toBeUndefined();
  });

  test("a turn's end of a session that has made no call, or that carries no message, sends nothing: no note is better than one on the wrong session", async () => {
    const list = listing("STAND");
    expect((await run("Stop", await stopOf(null, "Done."), list)).heard).toEqual([]);
    expect((await run("Stop", await stopOf("s-1a2b", null), list)).heard).toEqual([]);
  });

  test("a session of another is not taken for this one: the label is the one its own result gave, the last", async () => {
    const transcript = join(root, "updates.jsonl");
    await writeFile(transcript, "session: s-1111\nsession: s-2222\n");
    const ran = await run(
      "Stop",
      {
        hook_event_name: "Stop",
        session_id: "x",
        transcript_path: transcript,
        last_assistant_message: "m",
      },
      listing("STAND"),
    );
    expect(ran.heard[0]?.headers["x-uketsugi-session"]).toBe("s-2222");
  });

  test("a start asks the server whether it answers and sends it nothing of what Grok handed the hook", async () => {
    const ran = await run(
      "SessionStart",
      {
        hook_event_name: "SessionStart",
        prompt: "my password is hunter22",
        transcript_path: "/x/y",
      },
      listing("STAND"),
    );
    expect(ran.heard.map(({ method, path }) => `${method} ${path}`)).toEqual(["GET /api/connect"]);
    expect(ran.heard.map(({ body }) => body)).toEqual([""]);
  });

  test("a start only asks whether the server answers, and says nothing when it does", async () => {
    const ran = await run("SessionStart", { hook_event_name: "SessionStart" }, listing("STAND"));
    expect(ran.heard.map(({ method, path }) => `${method} ${path}`)).toEqual(["GET /api/connect"]);
    expect(ran.out).toBe("");
  });

  test("a start tells its person when the token is refused, as live Grok lists the server (the token filled in where the variable is set), and never says the token", async () => {
    const ran = await run(
      "SessionStart",
      { hook_event_name: "SessionStart" },
      listing("STAND", "Bearer wrongtoken"),
      () => ({ status: 401 }),
    );
    const said = JSON.parse(ran.out) as { systemMessage: string };
    expect(said.systemMessage).toContain("refused the token Grok sends");
    expect(said.systemMessage).toContain("`ukt token`");
    expect(said.systemMessage).toContain("Authorization header");
    expect(said.systemMessage).toContain("no memory");
    expect(ran.out).not.toContain("wrongtoken");
  });

  test("where the variable is not set, Grok lists its name and the message names it", async () => {
    const ran = await run(
      "SessionStart",
      { hook_event_name: "SessionStart" },
      listing("STAND", "Bearer ${UKT_TEST_TOKEN}"),
      () => ({ status: 401 }),
    );
    expect((JSON.parse(ran.out) as { systemMessage: string }).systemMessage).toContain(
      "the variable UKT_TEST_TOKEN",
    );
  });

  test("a start tells its person when the server is still starting, and when it cannot be reached", async () => {
    const starting = await run(
      "SessionStart",
      { hook_event_name: "SessionStart" },
      listing("STAND"),
      () => ({ status: 503 }),
    );
    expect((JSON.parse(starting.out) as { systemMessage: string }).systemMessage).toContain(
      "still starting",
    );
    const gone = await run(
      "SessionStart",
      { hook_event_name: "SessionStart" },
      listing("http://127.0.0.1:1"),
    );
    expect((JSON.parse(gone.out) as { systemMessage: string }).systemMessage).toContain(
      "could not be reached",
    );
  });

  test("only a whole label counts: s-abcdef and xsession: s-abcd are not one, and the last whole one wins", async () => {
    const send = async (text: string) => {
      const input = await stopOf("s-0000", "Done.");
      await writeFile(input.transcript_path, text);
      return (await run("Stop", input, listing("STAND"))).heard;
    };
    expect(await send("session: s-abcdef\n")).toEqual([]);
    expect(await send("xsession: s-abcd\n")).toEqual([]);
    expect(await send("session: s-ABCD\n")).toEqual([]);
    const ends = await send('{"text":"a\\nsession: s-1a2b"}\nsession: s-abcdef\n');
    expect(ends[0]?.headers["x-uketsugi-session"]).toBe("s-1a2b");
    const quoted = await send('"session: s-3c4d\\n"');
    expect(quoted[0]?.headers["x-uketsugi-session"]).toBe("s-3c4d");
  });

  test("a start says what it could not read: nothing printed, a layout it does not know, or a server that is off", async () => {
    const said = async (list: string) =>
      (
        JSON.parse((await run("SessionStart", { hook_event_name: "SessionStart" }, list)).out) as {
          systemMessage: string;
        }
      ).systemMessage;
    expect(await said("")).toContain("printed nothing");
    expect(await said("grok: something went wrong")).toContain("not in the layout");
    expect(await said(listing("STAND").replace('"enabled": true', '"enabled": false'))).toContain(
      "switched off",
    );
  });

  test("Claude Code's plugin, which Grok also runs, sends nothing from a Grok session but its start", async () => {
    const claude = join(PLUGINS, "claude-code/hooks/to-server.sh");
    const sent = async (event: string[]) => {
      await rm(join(root, "curl.log"), { force: true });
      // The input comes by a pipe of the shell's own, since the script may end before it reads any.
      execFileSync("sh", ["-c", 'echo \'{"session_id":"x"}\' | sh "$0" "$@"', claude, ...event], {
        env: {
          PATH: `${bin}:${process.env.PATH ?? ""}`,
          HOME: root,
          CLAUDE_PLUGIN_OPTION_URL: "http://127.0.0.1:1",
          CLAUDE_PROJECT_DIR: root,
          GROK_SESSION_ID: "01a2cb64-4303-7ae2-8053-3a71a3fcec86",
        },
        stdio: "ignore",
      });
      return (await readFile(join(root, "curl.log"), "utf8").catch(() => "")) !== "";
    };
    expect(await sent([])).toBe(false);
    expect(await sent(["UserPromptSubmit"])).toBe(false);
    expect(await sent(["SessionStart"])).toBe(true);
  });

  test("a start tells its person when Grok has no server named uketsugi, and a turn's end then says nothing", async () => {
    const start = await run("SessionStart", { hook_event_name: "SessionStart" }, listing(null));
    expect((JSON.parse(start.out) as { systemMessage: string }).systemMessage).toContain(
      "no server named uketsugi",
    );
    const stop = await run("Stop", await stopOf("s-1a2b", "Done."), listing(null));
    expect(stop.out).toBe("");
    expect(stop.heard).toEqual([]);
  });
});
