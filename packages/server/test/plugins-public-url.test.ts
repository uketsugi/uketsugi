/** An edition with a public address, behind a proxy that hides it, gives the folder's plugins from that address too. */
import { acceptToken } from "@uketsugi/core";
import type { ConnectInfo } from "@uketsugi/contracts";
import { afterAll, beforeAll, expect, test } from "vitest";
import { composeServer, openLocalPorts, type UketsugiServer } from "../src/index.ts";
import { fileURLToPath } from "node:url";

const PUBLIC = "https://memory.example.com";
const TOKEN = "ukt_test_token_for_the_public_address";
let local: Awaited<ReturnType<typeof openLocalPorts>>;
let server: UketsugiServer;
const ask = (path: string) =>
  server.fetch(
    new Request(`http://10.0.0.7:7410${path}`, {
      headers: { host: "10.0.0.7:7410", authorization: `Bearer ${TOKEN}` },
    }),
  );

beforeAll(async () => {
  local = await openLocalPorts({});
  await acceptToken(local.ports, local.owner, TOKEN, "test");
  server = composeServer({
    ports: local.ports,
    pluginsDir: fileURLToPath(new URL("../plugins", import.meta.url)),
    allowedHosts: ["10.0.0.7"],
    edition: { name: "own", refusals: undefined as never, publicUrl: PUBLIC },
  });
});

afterAll(async () => {
  await server.close();
  await local.close();
});

test("the folder's marketplace names each zip at the public address, not the one the request came by", async () => {
  const listed = (await (await ask("/plugins/marketplace.json")).json()) as {
    plugins: { source: { url: string } }[];
  };
  expect(listed.plugins.map((plugin) => plugin.source.url)).toEqual([
    `${PUBLIC}/plugins/claude-code.zip`,
  ]);
});

test("the Connect page's install lines fetch the plugins from the public address", async () => {
  const info = (await (await ask("/api/connect")).json()) as ConnectInfo;
  const install = info.harnesses.flatMap((harness) => harness.plugin?.install ?? []).join("\n");
  expect(install).toContain(`${PUBLIC}/plugins/antigravity.zip`);
  expect(install).not.toContain("10.0.0.7");
});
