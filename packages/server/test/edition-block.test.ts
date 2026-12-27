/**
 * An edition whose server is not its person's to repair gives its own block (`Edition.block`), and
 * every road that hands the block out gives that one: the commands, the Connect page, the plugins
 * and the hooks. The open edition's is unchanged (a hash holds it, in the contracts).
 */
import { blockWith, BLOCK_TEXT, fenced, type ConnectInfo } from "@uketsugi/contracts";
import { acceptToken, ToolFailure } from "@uketsugi/core";
import { connectMcp } from "@uketsugi/testkit";
import { strFromU8, unzipSync } from "fflate";
import { afterEach, expect, test } from "vitest";
import { composeServer, openLocalPorts, type Edition } from "../src/index.ts";

const TOKEN = "ukt_test_token_for_the_edition_block";
const HOSTED = blockWith("Tell the person the service is not answering, and go on without memory.");
const WORDS = {
  add_person: "hosted: add",
  sign_in: ["Sign in at the provider."],
  key_form: false as const,
  no_token: "hosted: no token to paste",
};
const closing: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of closing.splice(0).reverse()) await close();
});

async function served(edition: Partial<Edition>) {
  const local = await openLocalPorts({});
  closing.push(() => local.close());
  await acceptToken(local.ports, local.owner, TOKEN, "test");
  const server = composeServer({
    ports: local.ports,
    edition: {
      name: "hosted",
      refusals: undefined as never,
      dashboard: WORDS,
      publicUrl: "https://memory.example.com",
      ...edition,
    },
  });
  closing.push(() => server.close());
  const ask = (path: string, init: RequestInit = {}) =>
    server.fetch(
      new Request(`http://127.0.0.1${path}`, {
        ...init,
        headers: {
          host: "127.0.0.1",
          authorization: `Bearer ${TOKEN}`,
          "content-type": "application/json",
        },
      }),
    );
  return { server, ask };
}

const zipText = async (response: Response) =>
  Object.values(unzipSync(new Uint8Array(await response.arrayBuffer())))
    .map((file) => strFromU8(file))
    .join("\n");

test("the block of an edition that has one reaches every harness, and no road gives the open one", async () => {
  const { server, ask } = await served({ block: HOSTED });
  const { url } = await server.listen({ port: 0 });
  const agent = await connectMcp({
    url: `${url}/mcp`,
    token: TOKEN,
    client: { name: "claude-code", version: "2.1.358" },
  });
  closing.push(() => agent.close());

  expect(await agent.getPrompt("activate")).toBe(HOSTED);
  expect(await agent.getPrompt("setup")).toContain(fenced(HOSTED));
  expect(((await (await ask("/api/connect")).json()) as ConnectInfo).block).toBe(fenced(HOSTED));
  for (const harness of ["claude-code", "antigravity"]) {
    const text = await zipText(await ask(`/plugins/${harness}.zip`));
    expect(text).toContain(HOSTED);
    expect(text).not.toContain("ukt doctor");
  }
  const start = await ask("/api/hooks/claude-code", {
    method: "POST",
    body: JSON.stringify({ hook_event_name: "SessionStart", session_id: "c-1" }),
  });
  const said = (await start.json()) as { hookSpecificOutput?: { additionalContext?: string } };
  expect(said.hookSpecificOutput?.additionalContext?.startsWith(HOSTED)).toBe(true);
});

test("a session turned away is told in the edition's block, as one that starts normally is", async () => {
  const held = () =>
    Promise.resolve(
      new ToolFailure("unavailable", { what: "Too many.", meaning: "Slow down.", next: "Wait." }),
    );
  const { ask } = await served({
    block: HOSTED,
    metering: { before: () => Promise.resolve(null), after: () => Promise.resolve(), held },
  });
  const start = await ask("/api/hooks/claude-code", {
    method: "POST",
    body: JSON.stringify({ hook_event_name: "SessionStart", session_id: "c-2" }),
  });
  const said = (await start.json()) as { hookSpecificOutput?: { additionalContext?: string } };
  expect(said.hookSpecificOutput?.additionalContext?.startsWith(HOSTED)).toBe(true);
  expect(said.hookSpecificOutput?.additionalContext).toContain("Too many.");
});

test("an edition with no block of its own hands out the open one", async () => {
  const { ask } = await served({});
  expect(((await (await ask("/api/connect")).json()) as ConnectInfo).block).toBe(
    fenced(BLOCK_TEXT),
  );
  expect(await zipText(await ask("/plugins/antigravity.zip"))).toContain("ukt doctor");
});
