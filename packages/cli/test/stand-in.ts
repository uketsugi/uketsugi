/**
 * Test support: what the command line's verbs need of a running server, without the store behind
 * it. Something at a data directory's address that proves it holds the host's secret, describes
 * what a harness sends, lists no projects and reports no jobs, and leaves the record a server
 * leaves. A test of what the real server does starts the real one.
 */
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { connectInfo, hostProof } from "@uketsugi/server";
import { startFakeServer, type Answer } from "@uketsugi/testkit";

/** The job counts a server with nothing to do reports. */
const NO_JOBS = {
  waiting: 0,
  dead: 0,
  deadRecent: 0,
  deadEmbeds: 0,
  readingsWaiting: 0,
  readingsGivenUp: 0,
  lastReadingFailure: null,
};

/** The capabilities of an ordinary server of the open edition. */
export const PERSONAL = {
  edition: "personal",
  contract_version: "1",
  tools: [{ name: "search_facts" }],
  features: { vector: false },
  degraded: [],
};

export interface StandIn {
  /** What it says of itself at `/api/capabilities`. */
  readonly capabilities?: object;
  /** What it says at `/api/connect`, for the address it is at; the page's lines with a token by default. */
  readonly connect?: (url: string) => object;
  /** What it answers to any other path, the MCP route's `tools/list` by default. */
  readonly otherwise?: Answer;
  /** The port it takes; a free one when left out. */
  readonly port?: number;
}

/** Starts one for the server whose data is in `dataDir`, and records where it is as that server does. */
export async function standInUkt(dataDir: string, options: StandIn = {}) {
  const { capabilities = PERSONAL, connect, otherwise, port } = options;
  const server = await startFakeServer(async ({ path }) => {
    const asked = new URL(path, server.url);
    const key = (await readFile(join(dataDir, "host.key"), "utf8")).trim();
    const answers: Record<string, object> = {
      "/api/host-proof": { proof: hostProof(key, asked.searchParams.get("challenge") ?? "") },
      "/api/capabilities": capabilities,
      "/api/connect": connect?.(server.url) ?? connectInfo(server.url, null, false),
      "/api/projects": { projects: [] },
      "/healthz": { jobs: NO_JOBS },
    };
    const known = answers[asked.pathname];
    if (known !== undefined) return { body: known };
    return (
      otherwise ?? {
        body: { jsonrpc: "2.0", id: 1, result: { tools: [{ name: "search_facts" }] } },
      }
    );
  }, port);
  await writeFile(join(dataDir, "server.json"), JSON.stringify({ url: server.url }));
  return {
    url: server.url,
    async close() {
      await rm(join(dataDir, "server.json"), { force: true });
      await server.close();
    },
  };
}
