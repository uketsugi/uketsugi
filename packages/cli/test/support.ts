import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:net";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterEach } from "vitest";
import type { Io } from "../src/report.ts";

/** An `Io` that records what a verb printed and answers its questions from a script. */
export interface FakeIo extends Io {
  readonly outLines: string[];
  readonly errLines: string[];
  readonly questions: string[];
  readonly opened: string[];
}

export interface FakeIoOptions {
  interactive?: boolean;
  /** The system the verb runs on; Linux where it is left out. */
  platform?: NodeJS.Platform;
  answer?: boolean;
  secret?: string;
  /**
   * The programs of the machine a verb runs on. Left out, there are none: no service manager and
   * no harness, so no test reaches the ones of whoever runs it.
   */
  run?: Io["run"];
}

export function fakeIo(options: FakeIoOptions = {}): FakeIo {
  const io: FakeIo = {
    interactive: options.interactive ?? false,
    platform: options.platform ?? "linux",
    outLines: [],
    errLines: [],
    questions: [],
    opened: [],
    run: options.run ?? (() => Promise.resolve(null)),
    out: (line) => void io.outLines.push(line),
    err: (line) => void io.errLines.push(line),
    confirm: (question) => {
      io.questions.push(question);
      return Promise.resolve(options.answer ?? false);
    },
    secret: (question) => {
      io.questions.push(question);
      return Promise.resolve(options.secret ?? null);
    },
    progress: () => ({ update: () => undefined, stop: () => undefined }),
    open: (url) => {
      io.opened.push(url);
      return Promise.resolve(true);
    },
  };
  return io;
}

const made: string[] = [];

/** A new temporary directory, removed after the test. */
export async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "ukt-cli-"));
  made.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(made.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

/** A port nothing listens on now: where a test that must find no server points a verb, in place of the default one, which the machine's own server may hold. */
export async function unusedPort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((listening) => probe.listen(0, "127.0.0.1", listening));
  const { port } = probe.address() as { port: number };
  await new Promise((closed) => probe.close(closed));
  return port;
}

export const run = promisify(execFile);

/** The install script, and whether this machine is the one it installs for: the tests that run it here need both. */
export const INSTALLER = fileURLToPath(new URL("../../../deploy/install.sh", import.meta.url));
export const here = process.platform === "linux" && process.arch === "x64";

/** A tarball shaped like a release, whose `ukt` only says its version, and the tarball's SHA-256. */
export async function fakeRelease(
  dir: string,
  ukt = "#!/bin/sh\necho 0.0.0\n",
  version = "0.0.0",
): Promise<{ file: string; sha256: string }> {
  const bin = join(dir, "uketsugi-0.0.0-linux-x64", "bin");
  await mkdir(bin, { recursive: true });
  await writeFile(join(bin, "ukt"), ukt);
  await writeFile(join(dir, "uketsugi-0.0.0-linux-x64", "VERSION"), `uketsugi ${version}\n`);
  await chmod(join(bin, "ukt"), 0o755);
  const file = join(dir, "release.tar.gz");
  await run("tar", ["-czf", file, "-C", dir, "uketsugi-0.0.0-linux-x64"]);
  return {
    file,
    sha256: createHash("sha256")
      .update(await readFile(file))
      .digest("hex"),
  };
}
