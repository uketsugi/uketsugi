/**
 * What the Connect page is given, held by what it must be and not by a recording of it: for plugins
 * from a folder, from a server reached over HTTPS and from one reached over plain HTTP, each where
 * the harness is added with a token and where it is not. The sentences that say what was seen of a
 * harness are held by their bytes in `connect-sentences.test.ts`.
 */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { BLOCK_TEXT, fenced, type ConnectInfo } from "@uketsugi/contracts";
import { describe, expect, test } from "vitest";
import { connectInfo, HARNESSES, type PluginsFrom } from "../src/connect.ts";

const FOLDER = fileURLToPath(new URL("../plugins", import.meta.url));

const CASES: Record<string, { origin: string; from: PluginsFrom }> = {
  folder: { origin: "http://127.0.0.1:7410", from: { folder: FOLDER } },
  https: {
    origin: "https://memory.example.com",
    from: { url: "https://memory.example.com/plugins" },
  },
  http: { origin: "http://192.0.2.7:7410", from: { url: "http://192.0.2.7:7410/plugins" } },
};

/** Every case, with what the server gives it. */
const ANSWERS = Object.entries(CASES).flatMap(([name, { origin, from }]) =>
  [false, true].map((needsToken) => ({
    name: `${name}, ${needsToken ? "token" : "no token"}`,
    origin,
    from,
    needsToken,
    info: connectInfo(origin, from, needsToken),
  })),
);

/** Every text a row gives, one by one. */
const textsOf = (info: ConnectInfo): string[] =>
  info.harnesses.flatMap((harness) => [
    harness.add,
    ...[harness.add_where, harness.remove, harness.setup, harness.activate, harness.note].flatMap(
      (text) => text ?? [],
    ),
    ...[harness.more, harness.known].flatMap((text) => text ?? []),
    ...(harness.plugin === undefined ? [] : [harness.plugin.install, harness.plugin.remove]),
  ]);

const FROM_REPOSITORY = new Set(["codex", "grok"]);

describe("what the Connect page is given", () => {
  test.each(ANSWERS)("$name: every slot of every row is filled", ({ info }) => {
    // A `${NAME}` is a shell's or Grok's own, kept as it is.
    for (const text of textsOf(info)) expect(text).not.toMatch(/(?<!\$)\{\w+\}/);
  });

  test.each(ANSWERS)(
    "$name: the block is the server's, once, and each row's address is the server's",
    ({ info, origin }) => {
      expect(info.block).toBe(fenced(BLOCK_TEXT));
      expect(info.mcp_url).toBe(`${origin}/mcp`);
      expect(info.harnesses.map((harness) => harness.id)).toEqual(HARNESSES.map((row) => row.id));
      for (const harness of info.harnesses) expect(harness.add).toContain(`${origin}/mcp`);
    },
  );

  test.each(ANSWERS)("$name: how a row is added fits what it gives", ({ info }) => {
    for (const harness of info.harnesses) {
      expect(harness.add_where !== undefined, harness.id).toBe(harness.add_kind === "file");
      if (harness.add_kind === "url") expect(harness.add, harness.id).toBe(info.mcp_url);
    }
  });

  test.each(ANSWERS)(
    "$name: a token appears only where the server needs one",
    ({ info, needsToken }) => {
      expect(info.needs_token).toBe(needsToken);
      expect(JSON.stringify(info.harnesses).includes("Authorization")).toBe(needsToken);
    },
  );

  test("a plugin line names what exists: the folder's plugin where the folder is on the machine, the zip of the server otherwise", () => {
    const folder = ANSWERS.find(({ name }) => name === "folder, no token")?.info;
    for (const harness of folder?.harnesses ?? []) {
      if (harness.plugin === undefined) continue;
      const path = /(\/\S+\/plugins)(?:\/(\w[\w-]*))?/.exec(harness.plugin.install);
      expect(path, harness.id).not.toBeNull();
      expect(existsSync(`${path?.[1]}/${path?.[2] ?? ""}`), harness.id).toBe(true);
    }
    const away = ANSWERS.find(({ name }) => name === "https, no token")?.info;
    for (const harness of away?.harnesses ?? []) {
      // Codex's and Grok's take no address of ours: they come from the public repository.
      if (harness.plugin === undefined || FROM_REPOSITORY.has(harness.id)) continue;
      expect(harness.plugin.install, harness.id).toMatch(
        /https:\/\/memory\.example\.com\/plugins\/(marketplace\.json|[\w-]+\.zip)/,
      );
    }
  });

  test("the three addresses give three shapes: a folder, a zip over TLS, and a zip over plain HTTP where Claude Code takes none", () => {
    const plugins = (name: string) =>
      Object.fromEntries(
        (ANSWERS.find((answer) => answer.name === name)?.info.harnesses ?? []).map((harness) => [
          harness.id,
          harness.plugin?.install,
        ]),
      );
    const folder = plugins("folder, no token");
    const https = plugins("https, no token");
    const http = plugins("http, no token");
    expect(folder["antigravity"]).not.toContain("curl");
    expect(https["antigravity"]).toContain("curl -fsSL https://");
    expect(http["antigravity"]).toContain("curl -fsSL http://");
    expect(folder["claude-code"]).toBeDefined();
    expect(https["claude-code"]).toContain("marketplace https://");
    expect(http["claude-code"]).toBeUndefined();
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

describe("the Grok row", () => {
  const info = (needsToken: boolean) =>
    connectInfo("http://127.0.0.1:7410", null, needsToken).harnesses.find(
      (harness) => harness.id === "grok",
    );
  const row = info(false);

  test("says where the block goes, and that no command is typed", () => {
    expect(row?.add).toBe("grok mcp add uketsugi http://127.0.0.1:7410/mcp");
    expect(row?.instruction_file).toBe("~/.grok/rules/uketsugi.md");
    expect(row?.setup).toBeUndefined();
    expect(row?.activate).toBeUndefined();
  });

  test("says what it asks at the first call of a tool, which answer keeps, and what trust holds back", () => {
    expect(row?.note).toContain('"Allow (Uketsugi) Search Facts?"');
    expect(row?.note).toContain('"Always allow: all tools from Uketsugi"');
    expect(row?.note).toContain("Do you trust the contents of this directory?");
    expect(row?.note).toContain("was not tried here");
  });

  test("says that `grok -p` ends at what is not allowed, and what to allow", () => {
    expect(row?.more).toContain("ends the whole run");
    expect(row?.more).toContain("--allow 'MCPTool(uketsugi__*)'");
    expect(row?.more).toContain(
      "--allow 'Bash(git remote get-url origin)' --allow 'Bash(uname -n)'",
    );
    expect(row?.more).not.toContain("Bash(*)");
    expect(row?.more).toContain("start Grok at the terminal, where it asks instead of ending");
    expect(row?.more).toContain("Do not allow every command");
    expect(row?.more).not.toContain("python3");
  });

  test("says what was seen, with the version, and what was only read", () => {
    expect(row?.known).toContain("Grok 1.0.77");
    expect(row?.known).toContain("trusted by the environment and not by an answer");
    expect(row?.known).toContain("at the user scope it prints");
    expect(row?.known).toContain("from Grok's documents and was not run");
  });

  test("on a server that asks for a token, keeps the variable's name out of the token's way and the token out of its file", () => {
    const withToken = info(true);
    expect(withToken?.add).toBe(
      "grok mcp add uketsugi http://127.0.0.1:7410/mcp --header 'Authorization: Bearer ${UKT_TOKEN}'",
    );
    expect(withToken?.note).not.toMatch(/(?<!\$)\{/);
    expect(withToken?.note).toContain("where UKT_TOKEN is not set");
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
