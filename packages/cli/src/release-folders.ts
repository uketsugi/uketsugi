/** The release folders an install holds: the one in place, the one before it, and the one a settling is told about. */
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";

/** The first line of a release folder's `VERSION` file, as `ukt --version` says it; "unknown" where there is none. */
export async function versionIn(dir: string): Promise<string> {
  const text = await readFile(join(dir, "VERSION"), "utf8").catch(() => "");
  return /^uketsugi (\S+)/.exec(text)?.[1] ?? "unknown";
}

export async function isDir(path: string): Promise<boolean> {
  return (await stat(path).catch(() => null))?.isDirectory() === true;
}

/** Where the install script says the release it replaced is, when it left `.previous` alone: null otherwise. */
async function replacedAside(env: NodeJS.ProcessEnv): Promise<string | null> {
  const named = env["UKT_REPLACED"] ?? "";
  return named !== "" && (await isDir(named)) ? named : null;
}

/**
 * The releases a settling is about: the new one, the one before it (`.previous`, the way back),
 * and the one it replaced. The same release put over itself leaves `.previous` alone and says where
 * the release it replaced is: that is the one to put back where the new server does not answer.
 */
export async function releasesAt(lib: string, env: NodeJS.ProcessEnv) {
  const previous = `${lib}.previous`;
  const away = await replacedAside(env);
  const from = await versionIn(previous);
  return {
    away,
    to: await versionIn(lib),
    from,
    recorded: (await isDir(previous)) ? previous : null,
    had: away === null ? from : await versionIn(away),
  };
}

/** The number a migration's name starts with: `0011_deferrable_keys` is 11. */
export const migrationNumber = (name: string): number => Number.parseInt(name.slice(0, 4), 10);

/**
 * The newest migration a release in `dir` can read: the highest number among the migrations its
 * store package carries; null where its files do not show it.
 */
export async function newestMigrationOf(dir: string): Promise<number | null> {
  const packages = join(dir, "app", "node_modules", ".pnpm");
  const store = (await readdir(packages).catch(() => [])).find((name) =>
    name.startsWith("@uketsugi+store@"),
  );
  if (store === undefined) return null;
  const migrations = join(
    packages,
    store,
    "node_modules",
    "@uketsugi",
    "store",
    "dist",
    "migrations",
  );
  const numbers = (await readdir(migrations).catch(() => []))
    .filter((name) => /^\d{4}_/.test(name) && name.endsWith(".js"))
    .map(migrationNumber);
  return numbers.length === 0 ? null : Math.max(...numbers);
}
