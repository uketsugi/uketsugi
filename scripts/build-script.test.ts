/** What stops `deploy/build.sh` before it builds anything: the macOS runtime it would pack must be the right one. */
import { execFile } from "node:child_process";
import { chmod, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { expect, test } from "vitest";
import { tempDir } from "../packages/cli/test/support.ts";

const run = promisify(execFile);
const BUILD = fileURLToPath(new URL("../deploy/build.sh", import.meta.url));
const ran = (env: NodeJS.ProcessEnv) =>
  run("bash", [BUILD], { env: { ...process.env, ...env } }).then(
    () => ({ code: 0, stderr: "" }),
    (error: { code: number; stderr: string }) => error,
  );

test.runIf(process.platform === "linux" && process.arch === "x64")(
  "stops at once when the macOS Node it was given does not have the pinned SHA-256",
  async () => {
    const dir = await tempDir();
    const wrong = join(dir, "node-v24.21.0-darwin-arm64.tar.gz");
    await writeFile(wrong, "not the runtime");

    const { code, stderr } = await ran({ UKT_DARWIN_NODE_TARBALL: wrong });

    expect(code).toBe(1);
    expect(stderr).toContain("does not have the pinned SHA-256");
    expect(stderr).toContain("nothing was built");
  },
);

test.runIf(process.platform === "linux" && process.arch === "x64")(
  "stops at once when the Node of the building machine is not the version the macOS runtime is",
  async () => {
    const dir = await tempDir();
    const bin = join(dir, "bin");
    await mkdir(bin);
    // A Node that says it is another version, and is the real one for everything else.
    await writeFile(
      join(bin, "node"),
      `#!/bin/sh\nif [ "$2" = process.version ]; then echo v24.0.0; else exec '${process.execPath}' "$@"; fi\n`,
    );
    await chmod(join(bin, "node"), 0o755);

    const { code, stderr } = await ran({ PATH: `${bin}:${process.env["PATH"] ?? ""}` });

    expect(code).toBe(1);
    expect(stderr).toContain("carries Node v24.21.0, and this machine's Node is v24.0.0");
  },
);
