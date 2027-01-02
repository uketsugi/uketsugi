/**
 * What Grok's script does with what a person typed: held on disk until the turn ends, and then sent
 * with its answer or deleted, where a model reads the person's sessions and the switch is not off.
 */
import { readdirSync } from "node:fs";
import { mkdtemp, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { startFakeServer } from "@uketsugi/testkit";
import { describe, expect, test } from "vitest";
import { listing, root, run, stopOf, useGrokStandIns } from "./support/grok-script.ts";

useGrokStandIns();

describe("what Grok's script does with a typed prompt", () => {
  test("where a model reads the person's sessions, a prompt is held until its turn ends and then sent with its answer on the session the transcript names; with no model, or the option off, nothing is held or sent", async () => {
    const prompt = {
      hook_event_name: "UserPromptSubmit",
      session_id: "01a2cb64-4303-7ae2-8053-3a71a3fcec86",
      prompt: "Why do webhooks arrive twice?",
    };
    const turn = async (reads: boolean, environment: Record<string, string> = {}) => {
      const data = await mkdtemp(join(root, "data-"));
      const reading: Record<string, string> = reads ? { "X-Uketsugi-Reading": "true" } : {};
      const stand = await startFakeServer(() => ({
        headers: reading,
      }));
      const env = { CLAUDE_PLUGIN_DATA: data, ...environment };
      const list = listing("STAND");
      try {
        await run("SessionStart", { hook_event_name: "SessionStart" }, list, undefined, env, stand);
        await run("UserPromptSubmit", prompt, list, undefined, env, stand);
        const held = readdirSync(data).filter((name) => name.startsWith("held-"));
        await run("Stop", await stopOf("s-1a2b", "Because retries."), list, undefined, env, stand);
        return {
          held,
          left: readdirSync(data).filter((name) => name.startsWith("held-")),
          heard: stand.received.map((one) => ({
            line: `${one.method} ${one.path}`,
            // A start carries no body: it is the question whether a model reads, a GET.
            event:
              one.path === "/api/connect"
                ? "SessionStart"
                : (JSON.parse(one.body || "{}") as { hook_event_name?: string }).hook_event_name,
            session: one.headers["x-uketsugi-session"],
            capture: one.headers["x-uketsugi-capture"],
          })),
        };
      } finally {
        await stand.close();
      }
    };

    const reading = await turn(true);
    // The prompt was held on disk until the turn ended, and is gone after.
    expect(reading.held).toHaveLength(1);
    expect(reading.left).toEqual([]);
    expect(reading.heard).toMatchObject([
      { line: "GET /api/connect" },
      { event: "UserPromptSubmit", session: "s-1a2b", capture: "true" },
      { event: "Stop", session: "s-1a2b", capture: "true" },
    ]);

    for (const none of [await turn(false), await turn(true, { UKT_TURNS: "false" })]) {
      expect(none.held).toEqual([]);
      expect(none.heard.map((one) => one.event)).toEqual(["SessionStart", "Stop"]);
      expect(none.heard.every((one) => (one.capture ?? "") === "")).toBe(true);
    }
  });

  test("a prompt typed into Grok is never left on the disk: gone where the turn ends with no label or no message, and at the next start after a session that died", async () => {
    const prompt = {
      hook_event_name: "UserPromptSubmit",
      session_id: "01a2cb64-4303-7ae2-8053-3a71a3fcec86",
      prompt: "my password is hunter22",
    };
    const data = await mkdtemp(join(root, "data-"));
    const stand = await startFakeServer(() => ({ headers: { "X-Uketsugi-Reading": "true" } }));
    const env = { CLAUDE_PLUGIN_DATA: data, UKT_TURNS: "" };
    const list = listing("STAND");
    const held = () => readdirSync(data).filter((name) => name.startsWith("held-"));
    try {
      await run("SessionStart", { hook_event_name: "SessionStart" }, list, undefined, env, stand);
      // A turn whose session has no label is not sent, and what was typed is deleted at its end.
      for (const [label, message] of [
        [null, "Because retries."],
        ["s-1a2b", null],
      ] as const) {
        await run("UserPromptSubmit", prompt, list, undefined, env, stand);
        expect(held()).toHaveLength(1);
        await run("Stop", await stopOf(label, message), list, undefined, env, stand);
        expect(held()).toEqual([]);
      }
      expect(stand.received.some((one) => one.body.includes("hunter22"))).toBe(false);
      // What a session that died left, more than twelve hours ago, goes at the next start; a session still running keeps its own.
      await run("UserPromptSubmit", prompt, list, undefined, env, stand);
      await writeFile(join(data, "held-dead"), "{}");
      const old = new Date(Date.now() - 13 * 3_600_000);
      await utimes(join(data, "held-dead"), old, old);
      await run("SessionStart", { hook_event_name: "SessionStart" }, list, undefined, env, stand);
      expect(held()).toEqual(["held-01a2cb64-4303-7ae2-8053-3a71a3fcec86"]);
    } finally {
      await stand.close();
    }
  });
});
