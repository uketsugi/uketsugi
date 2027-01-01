/**
 * Codex's plugin holds the `Stop` hook and nothing else, and what a person has said yes to is kept
 * across our upgrades: Codex drops its trust in a plugin when anything in the plugin's folder
 * changes, the version included (seen, 0.172.0), so the folder changes only when its content does,
 * and then it says so in a version of its own.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { SERVER_NAME } from "@uketsugi/contracts";
import { describe, expect, test } from "vitest";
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
};

/** Each file of a folder by its path from there. */
function filesOf(folder: string, under = ""): Record<string, string> {
  const files: Record<string, string> = {};
  for (const entry of readdirSync(join(folder, under), { withFileTypes: true })) {
    const path = under === "" ? entry.name : `${under}/${entry.name}`;
    if (entry.isDirectory()) Object.assign(files, filesOf(folder, path));
    else files[path] = readFileSync(join(folder, path), "utf8");
  }
  return files;
}

const manifest = () =>
  JSON.parse(readFileSync(join(FOLDER, MANIFEST), "utf8")) as { version: string };

/** What the folder holds as a digest, the manifest's version not counted. */
function digestOf(files: Record<string, string>): string {
  const manifest = JSON.parse(files[MANIFEST] ?? "{}") as Record<string, unknown>;
  delete manifest["version"];
  const content: Record<string, string> = { ...files, [MANIFEST]: JSON.stringify(manifest) };
  const hash = createHash("sha256");
  for (const path of Object.keys(content).toSorted()) hash.update(`${path}\0${content[path]}\0`);
  return `sha256:${hash.digest("hex")}`;
}

describe("Codex's plugin", () => {
  test("holds the Stop hook and nothing else: no block, address, token or server", () => {
    const files = filesOf(FOLDER);
    expect(Object.keys(files).toSorted()).toEqual([MANIFEST, "hooks/hooks.json"]);
    const { hooks } = JSON.parse(files["hooks/hooks.json"] ?? "{}") as {
      hooks: Record<string, { hooks: Record<string, unknown>[] }[]>;
    };
    expect(Object.keys(hooks)).toEqual(["Stop"]);
    expect(hooks["Stop"]).toHaveLength(1);
    const [hook, ...more] = hooks["Stop"]?.[0]?.hooks ?? [];
    expect(more).toEqual([]);
    expect(hook).toMatchObject({ type: "mcp_tool", server: SERVER_NAME, tool: "hook" });
    expect(hook?.["input"]).toEqual({
      hook_event_name: "Stop",
      session_id: "${session_id}",
      last_assistant_message: "${last_assistant_message}",
    });
    const all = Object.values(files).join("\n");
    expect(all).not.toMatch(
      /mcpServers|https?:\/\/(?!github\.com)|token|Authorization|uketsugi:start/i,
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
      digestOf(filesOf(FOLDER)),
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
