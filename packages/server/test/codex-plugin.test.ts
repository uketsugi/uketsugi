/**
 * Codex's plugin holds a start hook, a prompt hook and two turn's-end hooks, and what a person has said yes to is kept
 * across our upgrades: Codex drops its trust in a plugin when anything in the plugin's folder
 * changes, the version included (seen, 0.172.0), so the folder changes only when its content does,
 * and then it says so in a version of its own.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { SERVER_NAME } from "@uketsugi/contracts";
import { describe, expect, test } from "vitest";
import { generatedCodexScript } from "../scripts/generate-plugins.ts";
import { digestOf, filesOf } from "./support/plugin-folder.ts";
import { PLUGIN_NAME } from "../src/connect.ts";
import { CODEX_PLUGIN_FOLDER, HARNESSES } from "../src/harnesses.ts";

const PLUGINS = fileURLToPath(new URL("../plugins", import.meta.url));
const FOLDER = join(PLUGINS, "codex");
const MANIFEST = ".codex-plugin/plugin.json";

/**
 * Every plugin version that was released, and the digest of the folder it was released with, the
 * version itself left out of it. A change to the folder takes a new line here, and a new line
 * takes a change to the folder: nobody can raise the version for nothing, or change the folder
 * under the same version.
 */
const RELEASED: Record<string, string> = {
  "1": "sha256:afc3e6a399dc94fd6269db84b231780680e8e32dcd3867d5f534d2f09214caf2",
  "2": "sha256:eb21dc22552a523fbcf708b0bce86adb926213d1b5248555c4d9f25092270a5e",
  "3": "sha256:3dd272f27eb4284e7a0fcce2947c1cd2b28ac39f22c2123f733642111f982575",
  "4": "sha256:edb8f2cc31151429423ce5cca710b156cc156a54d59d633fe284900a155a5e41",
  "5": "sha256:16e58e03614d2e8726617949bd57950c7e4e7c305075e55dee32086d9904f374",
  "6": "sha256:91eb64163a527f36a100dfca0849b4a8966b35515f9481b4489c3b754e3003ac",
};

const manifest = () =>
  JSON.parse(readFileSync(join(FOLDER, MANIFEST), "utf8")) as { version: string };

describe("Codex's plugin", () => {
  test("holds a start, a prompt and a turn's end, whose script is the one Claude Code's plugin sends with, and no block, address, token or server", () => {
    const files = filesOf(FOLDER);
    expect(Object.keys(files).toSorted()).toEqual([
      MANIFEST,
      "hooks/from-codex.sh",
      "hooks/hooks.json",
      "hooks/queue.sh",
      "hooks/to-server.sh",
    ]);
    const { hooks } = JSON.parse(files["hooks/hooks.json"] ?? "{}") as {
      hooks: Record<string, { hooks: Record<string, unknown>[] }[]>;
    };
    expect(Object.keys(hooks).toSorted()).toEqual(["SessionStart", "Stop", "UserPromptSubmit"]);
    // The closing note goes over the connection Codex has to the server, as it did, which serves a server Codex signs in to.
    const [note, ...more] = (hooks["Stop"] ?? []).flatMap((group) => group.hooks);
    expect(more).toHaveLength(1);
    expect(note).toMatchObject({ type: "mcp_tool", server: SERVER_NAME, tool: "hook" });
    expect(note?.["input"]).toEqual({
      hook_event_name: "Stop",
      session_id: "${session_id}",
      last_assistant_message: "${last_assistant_message}",
    });
    // Every other hook runs the one script, by the plugin's own folder.
    for (const [event, groups] of Object.entries(hooks)) {
      const commands = groups
        .flatMap((group) => group.hooks)
        .filter(({ type }) => type === "command");
      expect(commands, event).toMatchObject([
        { command: `sh "$PLUGIN_ROOT/hooks/from-codex.sh" ${event}` },
      ]);
    }
    const { path, text } = generatedCodexScript();
    expect(readFileSync(path, "utf8"), "run `pnpm generate`").toBe(text);
    expect(path).toBe(join(FOLDER, "hooks/to-server.sh"));
    // None of it names an address or holds a token: both are the person's, read from Codex.
    const own = [files["hooks/hooks.json"], files["hooks/from-codex.sh"], files[MANIFEST]].join(
      "\n",
    );
    expect(own).not.toMatch(
      /mcpServers|https?:\/\/(?!github\.com)|ukt_[0-9a-f]{12}|Authorization|uketsugi:start/i,
    );
    expect(JSON.parse(files[MANIFEST] ?? "{}")).toMatchObject({ name: PLUGIN_NAME });
  });

  test("is listed in Codex's own marketplace file, which Codex reads from the folder of plugins", () => {
    const listed = JSON.parse(
      readFileSync(join(PLUGINS, ".agents/plugins/marketplace.json"), "utf8"),
    ) as { name: string; plugins: { name: string; source: { path: string } }[] };
    expect(listed).toMatchObject({
      name: PLUGIN_NAME,
      plugins: [{ name: PLUGIN_NAME, source: { path: "./codex" } }],
    });
  });

  test("is listed by the public repository's own marketplace file at its root, which is what Codex reads where a person has no folder of ours, and names the same plugin", () => {
    const root = fileURLToPath(new URL("../../..", import.meta.url));
    const listed = JSON.parse(
      readFileSync(join(root, ".agents/plugins/marketplace.json"), "utf8"),
    ) as { name: string; plugins: { name: string; source: { path: string } }[] };
    expect(listed).toMatchObject({ name: PLUGIN_NAME, plugins: [{ name: PLUGIN_NAME }] });
    expect(join(root, listed.plugins[0]?.source.path ?? "")).toBe(FOLDER);
    // The install line names the same folder, from the one constant.
    expect(listed.plugins[0]?.source.path).toBe(`./${CODEX_PLUGIN_FOLDER}`);
    const line = HARNESSES.find(({ id }) => id === "codex")?.plugin?.fromRepository?.install;
    expect(line).toContain(`--sparse ${CODEX_PLUGIN_FOLDER} `);
  });

  test("changes its version when its files change and not otherwise, so that an upgrade of ours that changes nothing here leaves the person's trust standing", () => {
    const { version } = manifest();
    expect(RELEASED[version], `version ${version} has no line in RELEASED`).toBe(
      digestOf(filesOf(FOLDER), MANIFEST),
    );
    // Two versions of one content would drop the trust for nothing.
    const digests = Object.values(RELEASED);
    expect(new Set(digests).size).toBe(digests.length);
  });

  test("is not given the release's version, which changes at every release", () => {
    const cli = JSON.parse(
      readFileSync(new URL("../../cli/package.json", import.meta.url), "utf8"),
    ) as { version: string };
    expect(manifest().version).not.toContain(cli.version);
  });
});
