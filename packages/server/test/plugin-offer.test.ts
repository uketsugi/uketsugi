/**
 * What the `setup` command asks an agent to do about its harness's plugin: say what it does and
 * sends, ask the person, and install it on a yes alone. The measured words come first, unchanged.
 */
import { fileURLToPath } from "node:url";
import { PLUGIN_WORDS, promptText } from "@uketsugi/contracts";
import { acceptToken } from "@uketsugi/core";
import { closedAfterEach, connectMcp } from "@uketsugi/testkit";
import { expect, test } from "vitest";
import { instructionFileOf } from "../src/connect.ts";
import { composeServer, openLocalPorts, type ComposeOptions } from "../src/index.ts";

const TOKEN = "ukt_test_token_for_the_offer";
const PLUGINS = fileURLToPath(new URL("../plugins", import.meta.url));
const closing = closedAfterEach();

/** What a harness of this name is answered `setup` with, and the address it asked at. */
async function setupFor(client: string, options: Partial<ComposeOptions> = {}) {
  const local = await openLocalPorts({});
  closing.push(() => local.close());
  await acceptToken(local.ports, local.owner, TOKEN, "test");
  const server = composeServer({ ports: local.ports, pluginsDir: PLUGINS, ...options });
  closing.push(() => server.close());
  const { url } = await server.listen({ port: 0 });
  const agent = await connectMcp({
    url: `${url}/mcp`,
    token: TOKEN,
    client: { name: client, version: "1" },
  });
  closing.push(() => agent.close());
  return { url, text: await agent.getPrompt("setup") };
}

const measured = (client: string) => promptText("setup", instructionFileOf(client));

test("in Claude Code, set-up's own words come first to the letter, then what the plugin does and sends, then the question, then the line for a yes", async () => {
  const { url, text } = await setupFor("claude-code");
  expect(text.startsWith(measured("claude-code"))).toBe(true);
  const offer = text.slice(measured("claude-code").length);
  const order = [
    "unless `claude plugin list` already shows `uketsugi@uketsugi`",
    PLUGIN_WORDS,
    "ask me whether to install it, and wait for my answer",
    "If I say no, or nobody is there to answer, do not install it and do not bring it up again.",
    `claude plugin install uketsugi --marketplace ${PLUGINS} --config url=${url}`,
  ].map((part) => offer.indexOf(part));
  expect(order).not.toContain(-1);
  expect(order).toEqual(order.toSorted((a, b) => a - b));
  // What is sent of every turn, and the switch that sends none of it, are in the words said first.
  expect(PLUGIN_WORDS).toContain("what you type and the agent's final answers");
  expect(PLUGIN_WORDS).toContain("turn off the Claude Code plugin's capture option");
});

test("where a harness sends a token, the person is given the lines to run and the agent is told not to", async () => {
  const { text } = await setupFor("claude-code", { allowedHosts: ["memory.example.com"] });
  expect(text).toContain("do not run them yourself");
  expect(text.indexOf("export UKT_TOKEN=")).toBeLessThan(text.indexOf("claude plugin configure"));
  expect(text).not.toContain(TOKEN);
});

test("nothing is offered to a harness whose plugin is not one to choose, to a client nobody knows, or where the server has no plugins to give", async () => {
  expect((await setupFor("antigravity")).text).toBe(measured("antigravity"));
  expect((await setupFor("some-client")).text).toBe(measured("some-client"));
  expect((await setupFor("claude-code", { pluginsDir: undefined })).text).toBe(
    measured("claude-code"),
  );
});
