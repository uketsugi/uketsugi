import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, vi } from "vitest";
import { resolveHome } from "../src/home.ts";
import { rollback } from "../src/rollback.ts";
import type { FakeIo } from "./support.ts";
import { servingNow } from "../src/server-client.ts";
import { setup } from "../src/setup.ts";
import { HANG_GUARD_MS } from "@uketsugi/testkit";
import { account } from "./machine.ts";
import { tempDir } from "./support.ts";

/** A folder shaped like an installed release, whose `VERSION` says what it is. */
export async function release(dir: string, version: string): Promise<void> {
  await mkdir(join(dir, "bin"), { recursive: true });
  await writeFile(join(dir, "VERSION"), `uketsugi ${version}\nnode v24\n`);
  await writeFile(join(dir, "bin", "ukt"), "#!/bin/sh\n");
}

/** An account whose service has been set up from the release at `lib`, with the release before it kept beside. */
export async function installed(real = true) {
  const made = await account({ manager: true, linger: "no", real });
  const base = await tempDir();
  const lib = join(base, "uketsugi");
  await release(lib, "0.3.0+abc1234");
  await release(`${lib}.previous`, "0.2.0");
  const env = { ...made.env, UKT_LAUNCHER: join(lib, "bin", "ukt") };
  await setup(made.io(), { ...made.options, yes: true }, env);
  expect(made.machine.running).toBe(true);
  // A server of this test's own process answers late while it is busy.
  await vi.waitFor(
    async () => expect(await servingNow(resolveHome(made.dataDir, env))).not.toBeNull(),
    { timeout: HANG_GUARD_MS },
  );
  return { ...made, lib, env };
}

/** What `ukt rollback` says of its plan before it asks, the answer being no. */
export async function planned(
  io: (options: { interactive: boolean; answer: boolean }) => FakeIo,
  dataDir: string | undefined,
  env: NodeJS.ProcessEnv,
): Promise<string> {
  const asked = io({ interactive: true, answer: false });
  await rollback(asked, dataDir === undefined ? {} : { dataDir }, env).catch(() => undefined);
  return asked.errLines.join("\n");
}
