/** A setting turned back is told when it takes effect, also for a server a person started by hand. */
import { expect, test } from "vitest";
import { setup } from "../src/setup.ts";
import { account } from "./machine.ts";

test("says that a running server still has the settings it started with, whichever way a setting is turned", async () => {
  const { byHand, env, io, options } = await account();
  const alone = { ...options, service: false, yes: true };
  await setup(io(), alone, env);
  await byHand();

  const on = await setup(io(), { ...alone, requireToken: true }, env);
  const same = await setup(io(), { ...alone, requireToken: true }, env);
  const off = await setup(io(), { ...alone, requireToken: false }, env);

  const said = "is running with the settings it started with, not the ones given here";
  expect(on.lines.join("\n")).toContain(said);
  expect(same.lines.join("\n")).not.toContain(said);
  expect(off.lines.join("\n")).toContain(said);
});
