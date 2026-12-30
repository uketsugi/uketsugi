/** A verb that paused the service for its work and failed: both machines say whether the service is back. */
import { describe, expect, test } from "vitest";
import { resolveHome } from "../src/home.ts";
import { CliFailure } from "../src/report.ts";
import { pauseFor } from "../src/service.ts";
import { setup } from "../src/setup.ts";
import { account, macAccount } from "./machine.ts";

const MACHINES = [
  ["linux", () => account({ manager: true, linger: "no" })],
  ["darwin", () => macAccount()],
] as const;

describe.each(MACHINES)("on %s, work done with the service stopped that fails", (_, made) => {
  /** A service that runs, paused for `work` that fails; what the failure said. */
  async function failedWith(restarts: boolean): Promise<CliFailure> {
    const { dataDir, machine, env, io, options } = await made();
    await setup(io(), { ...options, yes: true }, env);
    const pause = await pauseFor(io(), env, resolveHome(dataDir, env), "restore");
    if (!restarts) machine.onStart = () => Promise.reject(new Error("the store is locked"));
    const failure = await pause
      ?.around(() =>
        Promise.reject(
          new CliFailure({
            what: "The snapshot is damaged.",
            meaning: "Nothing changed.",
            next: "Try another.",
          }),
        ),
      )
      .catch((error: unknown) => error);
    expect(machine.running).toBe(restarts);
    return failure as CliFailure;
  }

  test("says only the work's failure where the service is started again", async () => {
    const { failure } = await failedWith(true);

    expect(failure).toEqual({
      what: "The snapshot is damaged.",
      meaning: "Nothing changed.",
      next: "Try another.",
    });
  });

  test("also says that the service could not be started again, and how to start it", async () => {
    const { failure } = await failedWith(false);

    expect(failure.what).toBe("The snapshot is damaged.");
    expect(failure.meaning).toContain("The service could not be started again either:");
    expect(failure.next).toContain("Start the service with");
  });
});
