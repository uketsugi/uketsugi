/** The install script killed at each of its moves, over a release that is put over itself: the way back is right afterwards. */
import { execFile } from "node:child_process";
import { chmod, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { describe, expect, test } from "vitest";
import { fakeRelease, tempDir } from "./support.ts";

const run = promisify(execFile);
const INSTALLER = fileURLToPath(new URL("../../../deploy/install.sh", import.meta.url));
const here = process.platform === "linux" && process.arch === "x64";

/** A `ukt` that says its version and ends a settling as the test says. */
const ukt = (version: string) => `#!/bin/sh
case "$1 $2" in
  "--help ") echo "  upgrade [options]  fetch the newest release"; exit 0 ;;
  "upgrade --settle") [ -z "\${UKT_TEST_KILL:-}" ] || kill -9 $PPID; exit "\${UKT_TEST_SETTLE:-0}" ;;
esac
echo ${version}
`;

/** A `mv` that kills the script that called it, before the `nth` move it is asked for. */
const killingMv = (counter: string, nth: number) => `#!/bin/sh
n=$(($(cat ${counter} 2>/dev/null || echo 0) + 1))
echo $n > ${counter}
[ $n = ${nth} ] && kill -9 $PPID
exec /bin/mv "$@"
`;

describe.runIf(here)("deploy/install.sh killed at one of its moves", () => {
  test.each([1, 2, 3, 4])(
    "at point %i (three moves, then the settling): the next install of the same release leaves the way back as it was",
    async (nth) => {
      const dir = await tempDir();
      const home = join(dir, "home");
      const lib = join(home, ".local", "lib", "uketsugi");
      await mkdir(home);
      const make = async (version: string) => {
        const where = join(dir, `r-${version}-${nth}-${Math.random().toString(36).slice(2)}`);
        await mkdir(where);
        return fakeRelease(where, ukt(version), version);
      };
      const install = (
        release: { file: string; sha256: string },
        path = "/usr/bin:/bin",
        kill = "",
      ) =>
        run("sh", [INSTALLER, "--tarball", release.file, "--sha256", release.sha256], {
          env: { HOME: home, PATH: path, UKT_TEST_KILL: kill },
        }).catch((error: unknown) => error);
      await install(await make("0.1.0"));
      await install(await make("0.2.0"));
      const standIns = join(dir, "standins");
      await mkdir(standIns);
      await writeFile(join(standIns, "mv"), killingMv(join(dir, "count"), nth));
      await chmod(join(standIns, "mv"), 0o755);

      const killed = await install(
        await make("0.2.0"),
        nth === 4 ? "/usr/bin:/bin" : `${standIns}:/usr/bin:/bin`,
        nth === 4 ? "1" : "",
      );
      expect(killed).toMatchObject({ signal: "SIGKILL" });
      await install(await make("0.2.0"));

      const version = (folder: string) => readFile(join(folder, "VERSION"), "utf8");
      expect(await version(lib)).toBe("uketsugi 0.2.0\n");
      expect(await version(`${lib}.previous`)).toBe("uketsugi 0.1.0\n");
      const left = (await readdir(join(home, ".local", "lib"))).filter(
        (name) => !name.startsWith("uketsugi.installing"),
      );
      expect(left.sort()).toEqual(["uketsugi", "uketsugi.previous"]);
    },
  );
});
