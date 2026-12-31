/** `--tarball` names a file: the release the script was built with, or another. */
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { describe, expect, test } from "vitest";
import { fakeRelease, here, INSTALLER, run, tempDir } from "./support.ts";

/** A release file, and the copy of the script a build ships, built with `builtName` and `builtSum`. */
async function shipped(builtName: string, builtSum: (real: string) => string) {
  const dir = await tempDir();
  const { file, sha256 } = await fakeRelease(dir);
  const home = join(dir, "home");
  await mkdir(home);
  const script = join(dir, "install.sh");
  await writeFile(
    script,
    (await readFile(INSTALLER, "utf8")).replace(
      /^BUILT_LINUX_X64=.*$/m,
      `BUILT_LINUX_X64="${builtName} ${builtSum(sha256)}"`,
    ),
  );
  const install = () =>
    run("sh", [script, "--tarball", file], { env: { HOME: home, PATH: "/usr/bin:/bin" } }).then(
      (done) => done.stdout,
      (error: { stderr: string }) => error.stderr,
    );
  return { file, sha256, install };
}

describe.runIf(here)("deploy/install.sh with --tarball", () => {
  test("a release of another name is held to its own .sha256 file, not to the sum the script was built with", async () => {
    const { file, sha256, install } = await shipped("other.tar.gz", () => "0".repeat(64));

    const without = await install();
    await writeFile(`${file}.sha256`, `${sha256}  release.tar.gz\n`);
    const beside = await install();

    expect(without).toContain("there is no SHA-256 to check the release against.");
    expect(beside).toContain("Installed uketsugi 0.0.0");
  });

  test("the release the script was built with, named, is held to the sum it was built with, whatever lies beside it", async () => {
    const plain = await shipped("release.tar.gz", (real) => real);
    const tampered = await shipped("release.tar.gz", (real) => real);
    await appendFile(tampered.file, "x");
    const sum = createHash("sha256")
      .update(await readFile(tampered.file))
      .digest("hex");
    await writeFile(`${tampered.file}.sha256`, `${sum}  release.tar.gz\n`);

    const installed = await plain.install();
    const refused = await tampered.install();

    expect(installed).toContain("Installed uketsugi 0.0.0");
    expect(refused).toContain("the release does not have the expected SHA-256");
  });
});
