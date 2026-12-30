/**
 * The plugins this server ships, one folder for each harness that has one (`plugins/` beside this
 * package's code), and how a person gets them. On the server's own machine a harness installs
 * from the folder. From any other machine they are fetched from here: each plugin as a zip, and
 * for Claude Code the folder's marketplace file with the zip in place of the folder, which is
 * how it installs from an address. So the plugin a person has is the one of the server they use.
 *
 * Nothing in a plugin is secret, and a harness fetches one before its person has given it a
 * token, so these routes ask for none.
 */
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { strToU8, zipSync, type Zippable } from "fflate";
import { Hono, type Context, type MiddlewareHandler } from "hono";
import { HARNESSES, PLUGIN_NAME, PLUGINS_PATH, type PluginsFrom } from "./connect.ts";
import { notFound } from "./errors.ts";
import { reachedAt, reachedLocally } from "./guard.ts";
import { signedInPlugins } from "./signed-in-plugins.ts";

/** Where Claude Code looks for a marketplace's file, in its folder. */
const MARKETPLACE_FILE = ".claude-plugin/marketplace.json";

/** The date every file in a zip carries, so that the same files always make the same zip. */
const ZIP_DATE = new Date("2026-01-01T00:00:00Z");

/** The folder of plugins as it stands on this machine, its links followed; null where there is none. */
export function pluginsFolder(dir: string | undefined): string | null {
  return dir !== undefined && existsSync(join(dir, MARKETPLACE_FILE)) ? realpathSync(dir) : null;
}

/** Where the person at the other end of a request gets the plugins from: at the server's public address where it has one. */
export function pluginsFrom(
  c: Context,
  folder: string | null,
  publicUrl: string | undefined,
): PluginsFrom | null {
  if (folder === null) return null;
  return reachedLocally(c) ? { folder } : { url: `${originOf(c, publicUrl)}${PLUGINS_PATH}` };
}

/** Every file under a folder, by its path from there. */
function filesOf(folder: string, under = ""): Zippable {
  const files: Zippable = {};
  const entries = readdirSync(join(folder, under), { withFileTypes: true });
  for (const entry of entries.toSorted((a, b) => a.name.localeCompare(b.name, "en"))) {
    const path = under === "" ? entry.name : `${under}/${entry.name}`;
    if (entry.isDirectory()) Object.assign(files, filesOf(folder, path));
    else if (entry.isFile()) files[path] = readFileSync(join(folder, path));
  }
  return files;
}

/**
 * One plugin's files as a zip, at the top. The same files always make the same bytes: Claude Code
 * tells one version of the plugin from another by the zip's digest.
 */
function zipOf(files: Zippable): Uint8Array<ArrayBuffer> {
  return new Uint8Array(zipSync(files, { level: 9, mtime: ZIP_DATE }));
}

/** Every answer is checked again before it is used: a server upgraded since is not shown as it was. */
const noCache: MiddlewareHandler = async (c, next) => {
  await next();
  c.header("Cache-Control", "no-cache");
};

/** A marketplace's file as far as this reads it: each plugin by its folder. */
interface Marketplace {
  readonly plugins: readonly { readonly source: string }[];
}

/** Where the plugins are fetched from: a server's public address where it has one, else the address the request came by. */
export function originOf(c: Context, publicUrl: string | undefined): string {
  return publicUrl ?? reachedAt(c);
}

/**
 * The routes every server of plugins has: the marketplace file, each plugin as a zip under its
 * name, and nothing else. Never cached.
 */
function pluginRouter(
  marketplace: (c: Context) => object,
  zipNamed: (c: Context, name: string) => Uint8Array<ArrayBuffer> | null,
): Hono {
  const routes = new Hono();
  routes.use("*", noCache);
  routes.get("/marketplace.json", (c) => c.json(marketplace(c)));
  routes.get("/*", (c) => {
    const named = /\/([a-z-]+)\.zip$/.exec(c.req.path)?.[1];
    const zip = named === undefined ? null : zipNamed(c, named);
    return zip === null ? notFound(c) : c.body(zip, 200, { "Content-Type": "application/zip" });
  });
  routes.all("*", notFound);
  return routes;
}

/**
 * The plugin routes of a server its harnesses sign in to: the same two kinds of file, made here
 * for `publicUrl` (the server's own setting, or, where it has none, the address of the request).
 * The marketplace names no digest, as the folder's does not: Claude Code keeps the file for a while.
 */
export function signedInPluginRoutes(publicUrl: string | undefined, block: string): Hono {
  return pluginRouter(
    (c) => ({
      name: PLUGIN_NAME,
      owner: { name: PLUGIN_NAME },
      plugins: HARNESSES.filter((harness) => harness.plugin?.source === "marketplace").map(
        (harness) => ({
          name: PLUGIN_NAME,
          source: {
            source: "archive",
            url: `${originOf(c, publicUrl)}${PLUGINS_PATH}/${harness.id}.zip`,
          },
        }),
      ),
    }),
    (c, name) => {
      const files = signedInPlugins(originOf(c, publicUrl), block)[name];
      if (files === undefined) return null;
      const bytes: Zippable = {};
      for (const [path, text] of Object.entries(files)) bytes[path] = strToU8(text);
      return zipOf(bytes);
    },
  );
}

/** The plugin routes over a folder of plugins. Each zip is made when it is first asked for. */
export function pluginRoutes(folder: string, publicUrl: string | undefined): Hono {
  const zips = new Map<string, Uint8Array<ArrayBuffer>>();
  const names = readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
    .map((entry) => entry.name);
  // The folder's own file names each plugin by its folder; from an address each is its zip. The
  // zip's digest is left out: Claude Code keeps this file for a while, and a digest in a kept
  // copy would refuse the plugin of a server upgraded since.
  const marketplace = (c: Context): object => {
    const listed = JSON.parse(readFileSync(join(folder, MARKETPLACE_FILE), "utf8")) as Marketplace;
    const plugins = listed.plugins.map((plugin) => {
      const name = plugin.source.replace(/^\.\//, "");
      const url = `${originOf(c, publicUrl)}${PLUGINS_PATH}/${name}.zip`;
      return { ...plugin, source: { source: "archive", url } };
    });
    return { ...listed, plugins };
  };
  return pluginRouter(marketplace, (_c, name) => {
    if (!names.includes(name)) return null;
    const made = zips.get(name) ?? zipOf(filesOf(join(folder, name)));
    zips.set(name, made);
    return made;
  });
}
