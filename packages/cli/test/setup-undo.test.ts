/** A setting turned back is told when it takes effect, also for a server a person started by hand. */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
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
  // Run again with nothing changed, it is still so: the server has not been started since.
  expect(same.lines.join("\n")).toContain(said);
  expect(off.lines.join("\n")).toContain(said);
});

test("says, when a server set up before moves to another port, that agents added before still point at the old address and how that is put right", async () => {
  const { env, io, options } = await account();
  const alone = { ...options, service: false, yes: true };
  const first = await setup(io(), alone, env);
  const same = await setup(io(), alone, env);
  const moved = await setup(io(), { ...alone, port: "7499" }, env);

  const text = moved.lines.join("\n");
  expect(text).toContain("an agent added before still points at the old address");
  expect(text).toContain("`claude mcp remove uketsugi -s user`");
  // What it tells the person to do is something named on the screen, not a line that is not there.
  expect(text).toContain("with the line `ukt doctor` prints for it");
  expect(text).not.toContain("line below");
  expect(first.lines.join("\n")).not.toContain("still points");
  expect(same.lines.join("\n")).not.toContain("still points");
});

test("does not say that no harness needs a token while the running server, which says so, is to need one when it starts again", async () => {
  const { byHand, env, io, options } = await account();
  const alone = { ...options, service: false, yes: true };
  await setup(io(), alone, env);
  await byHand();

  const said = (await setup(io(), { ...alone, requireToken: true }, env)).lines.join("\n");

  expect(said).toContain("is running with the settings it started with");
  expect(said).not.toContain("No harness here needs a token");
  expect(said).toContain("Once it runs with the settings kept here");
});

test("gives no needs_token or harness lines in its data for a running server that is to need a token when it starts again", async () => {
  const { byHand, env, io, options } = await account();
  const alone = { ...options, service: false, yes: true };
  await setup(io(), alone, env);
  await byHand();

  const report = await setup(io(), { ...alone, requireToken: true }, env);

  expect(report.data).toMatchObject({ needs_token: null, harnesses: [] });
});

test("does not say a server moved from the built-in port when the one that runs, started by hand on another, is where set-up now puts it", async () => {
  const { byHand, dataDir, env, io, options } = await account();
  await mkdir(dataDir, { recursive: true });
  await writeFile(join(dataDir, "token"), "ukt_held\n", { mode: 0o600 });
  await byHand();

  const report = await setup(io(), { ...options, service: false, yes: true }, env);

  expect(report.lines.join("\n")).not.toContain("still points at the old address");
});
