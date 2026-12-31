/** The script put over a release that is older or newer than the one it replaces. */
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "vitest";
import { fakeRelease, INSTALLER, run, tempDir } from "./support.ts";

/** Installs the releases in the order given, each over the one before. */
async function installedInOrder(versions: [string, string]) {
  const dir = await tempDir();
  const home = join(dir, "home");
  await mkdir(home);
  const [one, two] = (await Promise.all(
    versions.map(async (version, at) => {
      const where = join(dir, `r-${at}`);
      await mkdir(where);
      return fakeRelease(where, `#!/bin/sh\necho ${version}\n`, version);
    }),
  )) as [{ file: string; sha256: string }, { file: string; sha256: string }];
  const install = (release: { file: string; sha256: string }) =>
    run("sh", [INSTALLER, "--tarball", release.file, "--sha256", release.sha256], {
      env: { HOME: home, PATH: "/usr/bin:/bin" },
    }).then(
      (ran) => ({ code: 0, ...ran }),
      (error: { code: number; stdout: string; stderr: string }) => error,
    );
  return { first: await install(one), second: await install(two) };
}

test("a release older than the one installed is not called an upgrade, and what it means for the store is said before it is put in", async () => {
  const { first, second } = await installedInOrder(["0.2.0", "0.1.0"]);

  expect(first.stdout).not.toContain("Upgrading");
  expect(second.stdout).not.toContain("Upgrading");
  expect(second.stdout.split("\n")[0]).toMatch(
    /^Putting uketsugi 0\.1\.0 in place of 0\.2\.0, which is newer, in /,
  );
  expect(second.stdout.split("\n")[1]).toContain("may have changed your store");
  expect(second.stdout).toContain("Installed uketsugi 0.1.0");
  expect(second.code).toBe(0);
});

test("a newer release, and one that differs only by its build, are upgrades as before", async () => {
  const { second } = await installedInOrder(["0.9.0", "0.10.0"]);
  const { second: built } = await installedInOrder(["0.3.0+abc1234", "0.3.0+def5678"]);

  expect(second.stdout).toContain("Upgrading uketsugi 0.9.0 to 0.10.0");
  expect(built.stdout).toContain("Upgrading uketsugi");
});
