/** What the install script asks of a person whose store is a PostgreSQL database, before it changes anything. */
import { execFile } from "node:child_process";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { describe, expect, test } from "vitest";
import { launchd } from "../src/launchd.ts";
import { systemd } from "../src/systemd.ts";
import type { Home } from "../src/home.ts";
import { fakeRelease, tempDir } from "./support.ts";

const run = promisify(execFile);
const INSTALLER = fileURLToPath(new URL("../../../deploy/install.sh", import.meta.url));
const here = process.platform === "linux" && process.arch === "x64";
const POSTGRES = '{"databaseUrl":"postgres://person:hunter2@db.example:5432/notes"}\n';
const WORDS = "take one with pg_dump before you go on.";

/** A release whose `ukt` knows the verb `upgrade` and settles at once. */
const scripted = (label: string): string => `#!/bin/sh
case "$1 $2" in
  "--help ") echo "  upgrade [options]  fetch the newest release"; exit 0 ;;
  "upgrade --settle") echo "settled by ${label}"; exit 0 ;;
esac
echo ${label}
`;

interface Host {
  /** What the person types at the question; left out, nobody is there. */
  readonly answer?: string;
  /** The release that started the script has said the words already. */
  readonly told?: boolean;
  /** The person says a copy is taken. */
  readonly copy?: boolean;
  /** The settings are in this folder of the home, which the person's service names, written as the service manager's file holds it. */
  readonly served?: string;
  readonly manager?: "systemd" | "launchd";
  readonly settings?: string;
}

/** Installs 0.1.0 and then 0.2.0 over it, with the host's settings written between, as a person upgrades. */
async function upgradeOver(host: Host) {
  const dir = await tempDir();
  const home = join(dir, "home");
  await mkdir(home);
  const releases = [];
  for (const version of ["0.1.0", "0.2.0"]) {
    await mkdir(join(dir, version));
    releases.push(await fakeRelease(join(dir, version), scripted(version), version));
  }
  if (host.answer !== undefined) await writeFile(join(dir, "terminal"), `${host.answer}\n`);
  const install = (release: { file: string; sha256: string }) =>
    run("sh", [INSTALLER, "--tarball", release.file, "--sha256", release.sha256], {
      env: {
        HOME: home,
        PATH: "/usr/bin:/bin",
        ...(host.told === true ? { UKT_STORE_TOLD: "1" } : {}),
        ...(host.copy === true ? { UKT_COPY_TAKEN: "1" } : {}),
        UKT_TTY: join(dir, host.answer === undefined ? "no-terminal" : "terminal"),
      },
    }).then(
      (ran) => ({ code: 0, ...ran }),
      (error: { code: number; stdout: string; stderr: string }) => error,
    );
  await install(releases[0] as { file: string; sha256: string });
  if (host.served !== undefined) {
    const manager = host.manager === "launchd" ? launchd : systemd;
    const file = manager.fileOf({ HOME: home });
    if (file === null) throw new Error("no place for the service's file");
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, manager.render(["/x/ukt"], { dataDir: join(home, host.served) } as Home));
  }
  const data = join(home, host.served ?? ".local/share/uketsugi");
  await mkdir(data, { recursive: true });
  await writeFile(join(data, "settings.json"), host.settings ?? POSTGRES);
  const upgraded = await install(releases[1] as { file: string; sha256: string });
  return { upgraded, lib: join(home, ".local", "lib", "uketsugi") };
}

describe.runIf(here)("deploy/install.sh over an earlier release whose store is PostgreSQL", () => {
  test("says that no copy is made and asks, and goes on when the answer is yes", async () => {
    const { upgraded, lib } = await upgradeOver({ answer: "y" });

    expect(upgraded.stderr).toContain(`This makes no copy of it: ${WORDS}`);
    expect(upgraded.stderr).toContain("Have you taken a copy, and shall the upgrade go on?");
    expect(upgraded.stderr).not.toContain("hunter2");
    expect(upgraded.code).toBe(0);
    expect(await readFile(join(lib, "VERSION"), "utf8")).toBe("uketsugi 0.2.0\n");
  });

  test("stops with nothing changed when the answer is no", async () => {
    const { upgraded, lib } = await upgradeOver({ answer: "n" });

    expect(upgraded.code).toBe(1);
    expect(upgraded.stderr).toContain("Nothing was installed.");
    expect(upgraded.stderr).toContain("you did not say a copy was taken");
    expect(await readFile(join(lib, "VERSION"), "utf8")).toBe("uketsugi 0.1.0\n");
    expect(await stat(`${lib}.previous`).catch(() => null)).toBeNull();
  });

  test("stops with nothing changed where nobody can be asked, and says how to go on", async () => {
    const { upgraded, lib } = await upgradeOver({});

    expect(upgraded.code).toBe(1);
    expect(upgraded.stderr).toContain("nobody is here to ask");
    expect(upgraded.stderr).toContain("UKT_COPY_TAKEN=1 ukt upgrade");
    expect(await readFile(join(lib, "VERSION"), "utf8")).toBe("uketsugi 0.1.0\n");
  });

  test("asks nothing of a person who says a copy is taken, nor of an embedded store, and does not say it twice after a release that said it", async () => {
    const copy = await upgradeOver({ copy: true });
    const embedded = await upgradeOver({ settings: "{}\n" });
    const said = await upgradeOver({ told: true });

    expect(copy.upgraded.code).toBe(0);
    expect(copy.upgraded.stderr).not.toContain("pg_dump");
    expect(embedded.upgraded.code).toBe(0);
    expect(embedded.upgraded.stderr).not.toContain("pg_dump");
    expect(said.upgraded.code).toBe(1);
    expect(said.upgraded.stderr).not.toContain(WORDS);
    expect(said.upgraded.stderr).toContain("nobody is here to ask");
  });

  test("finds the settings in the folder the person's service serves", async () => {
    const { upgraded } = await upgradeOver({ served: "elsewhere" });

    expect(upgraded.stderr).toContain(WORDS);
  });

  test.each([
    ["a space", "d with space", "systemd"],
    ["a quote", 'd"q', "systemd"],
    ["a percent sign", "d%p", "systemd"],
    ["a dollar sign", "d$p", "systemd"],
    ["a backslash", "d\\p", "systemd"],
    ["an ampersand, in a Mac's service file", "d&p", "launchd"],
    ["a less-than sign, in a Mac's service file", "d<p>q", "launchd"],
  ] as const)(
    "finds the settings in a folder with %s in its name",
    async (_name, folder, manager) => {
      const { upgraded } = await upgradeOver({ served: folder, manager });

      expect(upgraded.stderr).toContain(WORDS);
    },
  );
});
