/**
 * What the Connect page is given, held byte for byte to what the server gave when every harness's
 * plugin was code: for plugins from a folder, from a server reached over HTTPS and from one
 * reached over plain HTTP, each where the harness is added with a token and where it is not.
 */
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { connectInfo, HARNESSES, type PluginsFrom } from "../src/connect.ts";

/** The six answers, as JSON, recorded when the characterization was written. */
const RECORDED = JSON.parse(
  readFileSync(new URL("./connect-info.json", import.meta.url), "utf8"),
) as Record<string, unknown>;

const CASES: Record<string, { origin: string; from: PluginsFrom }> = {
  folder: { origin: "http://127.0.0.1:7410", from: { folder: "/srv/the plugins" } },
  https: {
    origin: "https://memory.example.com",
    from: { url: "https://memory.example.com/plugins" },
  },
  http: { origin: "http://192.0.2.7:7410", from: { url: "http://192.0.2.7:7410/plugins" } },
};

/** Every case, by the key it is recorded under. */
function answers(): Record<string, string> {
  const all: Record<string, string> = {};
  for (const [name, { origin, from }] of Object.entries(CASES)) {
    for (const needsToken of [false, true]) {
      all[`${name}, ${needsToken ? "token" : "no token"}`] = JSON.stringify(
        connectInfo(origin, from, needsToken),
        null,
        2,
      );
    }
  }
  return all;
}

describe("what the Connect page is given", () => {
  test("is, for every harness, what it was before the harnesses were data", () => {
    const now = answers();
    expect(Object.keys(now)).toHaveLength(6);
    for (const [key, text] of Object.entries(now)) {
      expect(text, key).toBe(JSON.stringify(RECORDED[key], null, 2));
    }
  });
});

describe("the harnesses the server knows", () => {
  test("are data: every row survives being written out as JSON and read back", () => {
    expect(JSON.parse(JSON.stringify(HARNESSES))).toStrictEqual(HARNESSES);
  });
});

describe("the Antigravity row", () => {
  test("says what it asks at the first calls and which answer lasts", () => {
    const info = connectInfo("http://127.0.0.1:7410", null, false);
    const row = info.harnesses.find((harness) => harness.id === "antigravity");
    expect(row?.more).toContain('asks "Allow calling this tool?"');
    expect(row?.more).toContain("it asks once for each tool");
    expect(row?.more).toContain("answer the third choice, which keeps the answer");
  });
});

describe("the Codex row", () => {
  const row = connectInfo("http://127.0.0.1:7410", null, false).harnesses.find(
    (harness) => harness.id === "codex",
  );

  test("says where the block goes, and that no command is typed", () => {
    expect(row?.instruction_file).toBe("~/.codex/AGENTS.md");
    expect(row?.setup).toBeUndefined();
    expect(row?.activate).toBeUndefined();
    expect(row?.note).toContain(
      "If CODEX_HOME is set, AGENTS.md and config.toml are in the folder it names",
    );
  });

  test("says what it asks at the first call of a tool and which answer keeps", () => {
    expect(row?.note).toContain('asks "Allow the uketsugi MCP server to run tool"');
    expect(row?.note).toContain("it asks once for each tool");
    expect(row?.note).toContain('answer the third choice, "Always allow"');
  });

  test("says that `codex exec` refuses the tools without the approval setting", () => {
    expect(row?.more).toContain("every tool that has no saved answer");
    expect(row?.more).toContain("or in the folder CODEX_HOME names");
    expect(row?.more).toContain(
      'default_tools_approval_mode = "approve"` stands under `[mcp_servers.uketsugi]` in config.toml (~/.codex/config.toml',
    );
  });

  test("says what was seen, with the version", () => {
    expect(row?.known).toContain("Codex 0.172.0");
    expect(row?.known).not.toContain("no session was started");
    expect(row?.known).toContain("took up and closed tasks that Claude Code had recorded");
  });
});

describe("the Codex row on a server that asks for a token", () => {
  const row = connectInfo("http://127.0.0.1:7410", null, true).harnesses.find(
    (harness) => harness.id === "codex",
  );

  test("says that Codex keeps the variable's name, so a terminal without the variable has no tools", () => {
    expect(row?.add).toContain("--bearer-token-env-var UKT_TOKEN");
    expect(row?.note).toContain("stores the name of the variable, not the token");
    expect(row?.note).toContain("where UKT_TOKEN is not set has no uketsugi tools");
    expect(row?.note).not.toContain("{");
  });
});
