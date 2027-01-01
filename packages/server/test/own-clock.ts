import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { onTestFinished } from "vitest";

/**
 * A `sleep` and a `date` for a script to run with that keep the script's own clock: `sleep` adds
 * what it was asked to a log and returns at once, and `date +%s` reads the log. What the script
 * waits is then what it chose to wait, which no load on the machine can change. `path` is the
 * PATH to give it, `slept` the seconds it slept so far. It is removed when the test ends.
 */
export async function ownClock() {
  const dir = await mkdtemp(join(tmpdir(), "clock-"));
  const log = join(dir, "slept");
  await writeFile(log, "");
  const { stdout } = await promisify(execFile)("/bin/sh", ["-c", "command -v date"]);
  await writeFile(join(dir, "sleep"), `#!/bin/sh\necho "$1" >> '${log}'\n`, { mode: 0o755 });
  const read = `awk '{s+=$1} END{print int(s)}' '${log}'`;
  await writeFile(
    join(dir, "date"),
    `#!/bin/sh\nif [ "$1" = +%s ]; then ${read}; else exec ${stdout.trim()} "$@"; fi\n`,
    { mode: 0o755 },
  );
  onTestFinished(() => rm(dir, { recursive: true }));
  return {
    path: `${dir}:${process.env["PATH"]}`,
    slept: async () =>
      (await readFile(log, "utf8")).split("\n").reduce((sum, line) => sum + Number(line || 0), 0),
  };
}
