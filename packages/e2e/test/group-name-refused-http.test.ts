/**
 * The same over the wire: a server with a group and its project, a person outside the group whose
 * agent names the project, and a name nobody made. The answer is the same text and the same error,
 * over `/mcp`, for a read and a write.
 */
import type { Invitation } from "@uketsugi/contracts";
import { connectMcp, type McpTestClient } from "@uketsugi/testkit";
import { afterAll, beforeAll, expect, test } from "vitest";
import { asHost, describeOnEachEngine, signInOnHost, type Host } from "./local-hosts.ts";

const ANN = "ukt_test_token_of_whoever_runs_the_server";

describeOnEachEngine("a group's project named by somebody outside the group, over /mcp", (open) => {
  let hosted: Host;
  let outside: McpTestClient;

  beforeAll(async () => {
    hosted = await open(ANN);
    const url = hosted.server.url;
    const invited = await asHost(url)("/api/people", {
      method: "POST",
      body: JSON.stringify({ name: "ben", operator_name: "ann" }),
    });
    const ben = ((await invited.json()) as Invitation).issued.find((one) => one.kind === "agent");
    const ann = await signInOnHost(url);
    await ann.post("/api/groups", { name: "household" });
    await ann.post("/api/projects", { slug: "flat", group: "household" });
    outside = await connectMcp({
      url: `${url}/mcp`,
      token: ben?.secret ?? "",
      client: { name: "ben-agent", version: "1" },
    });
  });
  afterAll(async () => {
    await outside.close();
    await hosted.close();
  });

  test("a read and a write are told the same whether the project exists or not", async () => {
    const told = async (project: string) => {
      const out: string[] = [];
      for (const [tool, args] of [
        ["search_facts", { query: "the bins" }],
        ["publish_fact", { claim: "The bins go out on Thursday", citations: "the person said so" }],
        ["publish_task", { title: "Put the bins out" }],
      ] as const) {
        const result = await outside.callTool(tool, { project, ...args });
        expect(result.isError).toBe(true);
        out.push(JSON.stringify(result).split(project).join("<name>"));
      }
      return out;
    };

    const real = await told("household/flat");
    expect(real).toEqual(await told("nobody-made/this"));
    expect(real[0]).toContain("<name> is none of your projects.");
    expect(real[0]).toContain("project_required");
  });
});
