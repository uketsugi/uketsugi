/**
 * The plugins of a server its harnesses sign in to (`signed-in-plugins.ts`): the marketplace file
 * and a zip for each harness, made from the server's own address; and the Connect page's lines for
 * them, which are what the names the harnesses keep are written from.
 */
import { BLOCK_TEXT, CLAUDE_PLUGIN_WORDS, type ConnectInfo } from "@uketsugi/contracts";
import { acceptToken } from "@uketsugi/core";
import { strFromU8, unzipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { composeServer, openLocalPorts, type UketsugiServer } from "../src/index.ts";

const TOKEN = "ukt_test_token_for_the_signed_in_plugins";
const PUBLIC = "https://memory.example.com";
const WORDS = {
  add_person: "hosted: add",
  sign_in: ["Sign in at the provider."],
  key_form: false as const,
  no_token: "hosted: no token to paste",
};

describe("a server its harnesses sign in to", () => {
  let local: Awaited<ReturnType<typeof openLocalPorts>>;
  let server: UketsugiServer;
  /** The request arrives by the machine's own name, over plain HTTP, as behind a proxy that ends TLS and says nothing. */
  const ask = (path: string) =>
    server.fetch(
      new Request(`http://127.0.0.1${path}`, {
        headers: { host: "127.0.0.1", authorization: `Bearer ${TOKEN}` },
      }),
    );
  const filesOf = async (path: string) => {
    const fetched = await ask(path);
    expect(fetched.status).toBe(200);
    expect(fetched.headers.get("content-type")).toBe("application/zip");
    const bytes = new Uint8Array(await fetched.arrayBuffer());
    return Object.fromEntries(
      Object.entries(unzipSync(bytes)).map(([path, file]) => [path, strFromU8(file)]),
    );
  };

  beforeAll(async () => {
    local = await openLocalPorts({});
    await acceptToken(local.ports, local.owner, TOKEN, "test");
    server = composeServer({
      ports: local.ports,
      edition: {
        name: "hosted",
        refusals: undefined as never,
        dashboard: WORDS,
        publicUrl: PUBLIC,
      },
    });
  });

  afterAll(async () => {
    await server.close();
    await local.close();
  });

  test("serves a marketplace file that names the Claude Code zip at its public address, whatever address the request came by", async () => {
    const listed = await ask("/plugins/marketplace.json");
    expect(listed.status).toBe(200);
    expect(await listed.json()).toEqual({
      name: "uketsugi",
      owner: { name: "uketsugi" },
      plugins: [
        {
          name: "uketsugi",
          source: { source: "archive", url: `${PUBLIC}/plugins/claude-code.zip` },
        },
      ],
    });
  });

  test("hands Claude Code a plugin of its address, the block and its two hooks, with no token, header or option", async () => {
    const files = await filesOf("/plugins/claude-code.zip");
    expect(Object.keys(files).toSorted()).toEqual([
      ".claude-plugin/plugin.json",
      "block.md",
      "hooks/hooks.json",
    ]);
    expect(JSON.parse(files[".claude-plugin/plugin.json"] ?? "")).toMatchObject({
      name: "uketsugi",
      mcpServers: { uketsugi: { type: "http", url: `${PUBLIC}/mcp` } },
    });
    expect(files["block.md"]).toBe(BLOCK_TEXT);
    // A configured header would stop Claude Code signing in by itself; nothing here is secret.
    expect(Object.values(files).join("\n")).not.toMatch(
      /Authorization|Bearer|userConfig|token|headers/i,
    );

    const { hooks } = JSON.parse(files["hooks/hooks.json"] ?? "") as {
      hooks: Record<string, { matcher?: string; hooks: Record<string, unknown>[] }[]>;
    };
    // Not SessionEnd (an error at every exit of an interactive session) and not the start as a call of the server (skipped at launch).
    expect(Object.keys(hooks).toSorted()).toEqual(["PreToolUse", "SessionStart", "Stop"]);
    expect(hooks["SessionStart"]?.[0]?.hooks).toEqual([
      { type: "command", command: "cat", args: ["${CLAUDE_PLUGIN_ROOT}/block.md"] },
    ]);
    const told = [hooks["PreToolUse"], hooks["Stop"]].flatMap(
      (entries) => entries?.flatMap((e) => e.hooks) ?? [],
    );
    expect(told).toHaveLength(2);
    for (const hook of told) {
      expect(hook).toMatchObject({
        type: "mcp_tool",
        server: "plugin:uketsugi:uketsugi",
        tool: "hook",
        onFailure: "continue",
      });
    }
    expect(
      told.map((hook) => (hook["input"] as Record<string, string>)["hook_event_name"]),
    ).toEqual(["PreToolUse", "Stop"]);
    expect(hooks["PreToolUse"]?.[0]?.matcher).toBe("mcp__plugin_uketsugi_uketsugi__.*");
  });

  test("hands Antigravity its server at the public address and the block as a rule, and the same files make the same zip", async () => {
    const files = await filesOf("/plugins/antigravity.zip");
    expect(Object.keys(files).toSorted()).toEqual([
      "mcp_config.json",
      "plugin.json",
      "rules/AGENTS.md",
    ]);
    expect(JSON.parse(files["mcp_config.json"] ?? "")).toEqual({
      mcpServers: { uketsugi: { url: `${PUBLIC}/mcp` } },
    });
    expect(files["rules/AGENTS.md"]).toBe(BLOCK_TEXT);
    expect(Object.values(files).join("\n")).not.toMatch(/Authorization|Bearer|token|headers/i);
    const [first, second] = await Promise.all(
      [1, 2].map(async () => (await ask("/plugins/antigravity.zip")).arrayBuffer()),
    );
    expect(new Uint8Array(first ?? new ArrayBuffer(0))).toEqual(
      new Uint8Array(second ?? new ArrayBuffer(0)),
    );
    expect((await ask("/plugins/other.zip")).status).toBe(404);
  });

  const rowsOf = async () => {
    const info = (await (await ask("/api/connect")).json()) as ConnectInfo;
    return {
      info,
      rows: Object.fromEntries(info.harnesses.map((harness) => [harness.id, harness])),
    };
  };

  test("the Connect page gives Claude Code one line and its sign-in, how to update and how to remove with the sign-out, and what it takes the place of before the line", async () => {
    const { rows } = await rowsOf();
    // Claude Code fetches a plugin over TLS only: the public address is https, whatever the request came by.
    expect(rows["claude-code"]?.plugin).toMatchObject({
      install: `claude plugin install uketsugi --marketplace ${PUBLIC}/plugins/marketplace.json && claude mcp login plugin:uketsugi:uketsugi`,
      update: "claude plugin update uketsugi@uketsugi",
      remove:
        "claude mcp logout plugin:uketsugi:uketsugi; claude plugin marketplace remove uketsugi",
      adds_server: true,
    });
    const plugin = rows["claude-code"]?.plugin;
    // One line takes out every way it came: a command's server in whatever scope, and the plugin of a server of one's own.
    expect(plugin?.take_out).toBe(
      "claude mcp remove uketsugi; claude plugin marketplace remove uketsugi",
    );
    // Two short sentences before the line, which say nothing of what stands beside what.
    expect(plugin?.replaces).toMatch(
      /^Do you already have uketsugi in Claude Code[^?]*\? Then [^.]*\.$/,
    );
    expect(plugin?.replaces).not.toMatch(/beside|hides|choose/);
    // The two messages of a paste made without it are met by the page's own words.
    expect(plugin?.if_stuck).toContain('No MCP server named "plugin:uketsugi:uketsugi"');
    expect(plugin?.if_stuck).toContain('Cannot add marketplace "uketsugi"');
    expect(rows["claude-code"]?.sign_in).toContain("claude mcp login plugin:uketsugi:uketsugi");
    // What it says it sends is true where the only plugins are Claude Code's and Antigravity's: no other harness is named.
    expect(plugin?.offer?.about).toBe(CLAUDE_PLUGIN_WORDS);
    expect(plugin?.offer?.about).not.toMatch(/Codex|Grok|UKT_TURNS/);
  });

  test("the Connect page names the server as Antigravity's list shows it, and what its take-out line answers of what was never there", async () => {
    const { rows } = await rowsOf();
    expect(rows["antigravity"]?.sign_in).toContain("choose `uketsugi_uketsugi`");
    expect(rows["antigravity"]?.plugin?.replaces).toContain('answers "Uninstalled"');
  });

  test("the Connect page gives Antigravity the same, and every harness with no plugin today's steps", async () => {
    const { info, rows } = await rowsOf();
    expect(rows["antigravity"]?.plugin).toMatchObject({
      install: `d=$(mktemp -d) && curl -fsSL ${PUBLIC}/plugins/antigravity.zip -o $d/p.zip && unzip -q $d/p.zip -d $d/uketsugi && agy plugin install $d/uketsugi`,
      update: rows["antigravity"]?.plugin?.install,
      remove: "agy plugin uninstall uketsugi",
      adds_server: true,
    });
    expect(rows["antigravity"]?.plugin?.take_out).toBe(
      "agy mcp remove uketsugi; agy plugin uninstall uketsugi",
    );
    expect(rows["antigravity"]?.plugin?.replaces).toContain("Do you already have uketsugi");
    expect(rows["antigravity"]?.plugin?.replaces).not.toMatch(/beside|hides|choose/);
    expect(rows["antigravity"]?.plugin?.if_stuck).toContain("uketsugi_uketsugi");
    // The harnesses with no plugin keep today's steps.
    for (const id of ["grok", "vscode", "cursor", "other"]) {
      expect(rows[id]?.plugin, id).toBeUndefined();
      expect(rows[id]?.add, id).toContain(PUBLIC);
    }
    expect(JSON.stringify(info)).not.toMatch(/UKT_TOKEN|configure|--config/);
  });

  test("the Connect page gives Codex its sign-in and its plugin, which is the repository's and holds none of this server's address", async () => {
    const { rows } = await rowsOf();
    expect(rows["codex"]?.sign_in).toContain("codex mcp login uketsugi");
    expect(rows["codex"]?.sign_in).toContain("codex mcp login --no-browser uketsugi");
    expect(rows["codex"]?.sign_in).not.toMatch(/not tried|UKT_TOKEN/);
    expect(rows["codex"]?.known).toMatch(/^run here: Codex 0\.172\.0 added the address/);
    expect(rows["codex"]?.plugin).toMatchObject({
      install: expect.stringContaining("codex plugin marketplace add uketsugi/uketsugi") as string,
      adds_server: false,
    });
    expect(rows["codex"]?.plugin?.install).not.toContain(PUBLIC);
    expect(rows["codex"]?.plugin?.update).toBe(
      "codex plugin marketplace upgrade uketsugi && codex plugin add uketsugi@uketsugi",
    );
    expect(rows["codex"]?.plugin?.replaces).toBeUndefined();
  });
});

test("a server with no public address of its own gives the address the request came by, and Claude Code no plugin over plain HTTP", async () => {
  const local = await openLocalPorts({});
  await acceptToken(local.ports, local.owner, TOKEN, "test");
  const server = composeServer({
    ports: local.ports,
    edition: { name: "hosted", refusals: undefined as never, dashboard: WORDS },
  });
  try {
    const info = (await (
      await server.fetch(
        new Request("http://127.0.0.1/api/connect", {
          headers: { host: "127.0.0.1", authorization: `Bearer ${TOKEN}` },
        }),
      )
    ).json()) as ConnectInfo;
    const rows = Object.fromEntries(info.harnesses.map((harness) => [harness.id, harness]));
    expect(rows["claude-code"]?.plugin).toBeUndefined();
    expect(rows["claude-code"]?.add).toContain("claude mcp add --transport http");
    expect(rows["antigravity"]?.plugin?.install).toContain(
      "http://127.0.0.1/plugins/antigravity.zip",
    );
  } finally {
    await server.close();
    await local.close();
  }
});
