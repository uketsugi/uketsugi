/**
 * A harness that has a plugin is one row of `HARNESSES`, and everything that serves its plugin is
 * made from the row: this holds that nothing is missing for a row, and nothing is served for none.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { connectInfo, HARNESSES, PLUGINS_PATH } from "../src/connect.ts";
import { signedInPlugins } from "../src/signed-in-plugins.ts";

const FOLDER = fileURLToPath(new URL("../plugins", import.meta.url));
const MANIFEST = {
  "claude-code": ".claude-plugin/plugin.json",
  antigravity: "plugin.json",
  codex: ".codex-plugin/plugin.json",
};
const ORIGIN = "https://memory.example.com";
const withPlugin = HARNESSES.filter((harness) => harness.plugin !== undefined);
const read = (path: string) => JSON.parse(readFileSync(join(FOLDER, path), "utf8")) as unknown;

describe("every harness with a plugin", () => {
  test.each(withPlugin.map((harness) => harness.id))(
    "%s has its folder, its zip and its lines",
    (id) => {
      expect(existsSync(join(FOLDER, id)), "folder").toBe(true);
      // Made for the server's hosted edition, whose people sign in: only where the row says how.
      if (withPlugin.find((harness) => harness.id === id)?.plugin?.signedIn !== undefined)
        expect(Object.keys(signedInPlugins(ORIGIN, "block")), "signed-in zip").toContain(id);
      const row = (info: ReturnType<typeof connectInfo>) =>
        info.harnesses.find((harness) => harness.id === id)?.plugin;
      const from = row(connectInfo(ORIGIN, { url: `${ORIGIN}${PLUGINS_PATH}` }, false));
      // A plugin the harness reads only from a folder has no lines from an address, unless the row has a line from the public repository.
      const own = withPlugin.find((harness) => harness.id === id)?.plugin;
      if (own?.source === "local" && own.fromRepository === undefined)
        expect(from, "no lines from an address").toBeUndefined();
      else if (own?.source === "local")
        expect(from?.install, "lines from the repository").toBe(
          own.fromRepository?.install.replaceAll("{plugin}", "uketsugi"),
        );
      else expect(from?.install, "lines from an address").toContain(`${ORIGIN}${PLUGINS_PATH}`);
      expect(
        row(connectInfo(ORIGIN, { folder: FOLDER }, false))?.install,
        "lines from the folder",
      ).toBeDefined();
    },
  );

  test("that installs from a marketplace is in the folder's marketplace file", () => {
    const listed = (read(".claude-plugin/marketplace.json") as { plugins: { source: string }[] })
      .plugins;
    const sources = withPlugin.filter((harness) => harness.plugin?.source === "marketplace");
    expect(listed.map((plugin) => plugin.source).toSorted()).toEqual(
      sources.map((harness) => `./${harness.id}`).toSorted(),
    );
  });

  test("Codex and Grok each find a marketplace file of their own: neither can install Claude Code's plugin from this folder", () => {
    for (const file of [".agents/plugins/marketplace.json", ".grok-plugin/marketplace.json"])
      expect(existsSync(join(FOLDER, file)), file).toBe(true);
    expect(read(".grok-plugin/marketplace.json")).toMatchObject({
      plugins: [{ name: "uketsugi", source: "./grok" }],
    });
    expect(read(".agents/plugins/marketplace.json")).toMatchObject({
      plugins: [{ name: "uketsugi", source: { path: "./codex" } }],
    });
  });

  test("names and addresses itself the same in the folder's manifest and the signed-in one", () => {
    const files = signedInPlugins(ORIGIN, "block");
    for (const { id } of withPlugin.filter((harness) => harness.plugin?.signedIn !== undefined)) {
      const folder = read(`${id}/${MANIFEST[id as keyof typeof MANIFEST]}`) as Record<
        string,
        string
      >;
      const made = JSON.parse(files[id]?.[MANIFEST[id as keyof typeof MANIFEST]] ?? "{}") as Record<
        string,
        string
      >;
      expect(made, id).toMatchObject({ name: folder["name"], homepage: folder["homepage"] });
    }
  });
});

describe("what is served and made", () => {
  test("has a row for every folder and for every signed-in plugin", () => {
    const ids = withPlugin.map((harness) => harness.id).toSorted();
    const folders = readdirSync(FOLDER, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
      .map((entry) => entry.name);
    expect(folders.toSorted()).toEqual(ids);
    expect(Object.keys(signedInPlugins(ORIGIN, "block")).toSorted()).toEqual(
      withPlugin
        .filter((harness) => harness.plugin?.signedIn !== undefined)
        .map(({ id }) => id)
        .toSorted(),
    );
  });
});
