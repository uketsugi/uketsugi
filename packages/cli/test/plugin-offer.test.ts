/**
 * Set-up's offer of a harness's plugin: a person at the terminal is told what it does and sends,
 * then asked, and nothing of their harness's is touched but on a yes. The harness here is a
 * stand-in that keeps what it was told; no real one is run.
 */
import { PLUGIN_WORDS } from "@uketsugi/contracts";
import { connectInfo } from "@uketsugi/server";
import { describe, expect, test } from "vitest";
import type { Io, Ran } from "../src/report.ts";
import { setup } from "../src/setup.ts";
import { account } from "./machine.ts";
import { standInUkt } from "./stand-in.ts";

const LIST = "claude plugin list";
const ok = (stdout = ""): Ran => ({ code: 0, stdout, stderr: "" });

/** An account whose server runs, with Claude Code there or not, and its plugin in it or not. */
async function withHarness(
  has: { claude?: boolean; installed?: boolean; fails?: boolean; needsToken?: boolean } = {},
) {
  const { env, io, options, free, origin, dataDir } = await account();
  await setup(io(), options, env);
  await free();
  const served = await standInUkt(dataDir, {
    port: Number(options.port),
    connect: (url) =>
      connectInfo(url, { folder: "/opt/uketsugi/plugins" }, has.needsToken === true),
  });
  const ran: { line: string; token: string | undefined }[] = [];
  const run: Io["run"] = (program, args, given) => {
    if (program !== "sh") return Promise.resolve(null);
    const line = args[1] ?? "";
    ran.push({ line, token: given.env["UKT_TOKEN"] });
    if (has.claude === false)
      return Promise.resolve({ code: 127, stdout: "", stderr: "not found" });
    if (line === LIST)
      return Promise.resolve(ok(has.installed === true ? "❯ uketsugi@uketsugi" : ""));
    return Promise.resolve(
      has.fails === true
        ? { code: 1, stdout: "", stderr: "Marketplace not found" }
        : ok("installed"),
    );
  };
  const install = `claude plugin install uketsugi --marketplace /opt/uketsugi/plugins --config url=${origin}`;
  return { env, io, options, run, ran, install, close: () => served.close() };
}

const ADD = /claude mcp add/;

describe("ukt setup, where Claude Code is on the machine", () => {
  test("says what the plugin does and sends, asks, and on a yes installs it and gives nothing more to add", async () => {
    const { env, io, options, run, ran, install, close } = await withHarness();
    const asked = io({ interactive: true, answer: true, run });

    const report = await setup(asked, options, env);

    await close();
    expect(asked.errLines.join("\n")).toContain(PLUGIN_WORDS);
    expect(asked.questions).toEqual(["Install the plugin in Claude Code?"]);
    expect(ran.map(({ line }) => line)).toEqual([LIST, install]);
    const said = report.lines.join("\n");
    expect(said).toContain("its plugin is installed, and brings the server and the block");
    expect(said).not.toMatch(ADD);
    // The other harnesses' lines are as they were.
    expect(said).toContain("agy mcp add");
  });

  test("on a no installs nothing, and says no more of it", async () => {
    const { env, io, options, run, ran, close } = await withHarness();
    const asked = io({ interactive: true, answer: false, run });

    const report = await setup(asked, options, env);

    await close();
    expect(asked.questions).toHaveLength(1);
    expect(ran.map(({ line }) => line)).toEqual([LIST]);
    expect(report.lines.join("\n")).toMatch(ADD);
    expect(report.lines.join("\n")).not.toMatch(/Claude Code has a plugin|claude plugin/);
  });

  test.each([
    ["--yes", { yes: true }, true],
    ["nobody at the terminal", {}, false],
    ["--json", { json: true }, true],
  ])(
    "with %s runs nothing of the harness's and says how to be asked",
    async (_name, flags, interactive) => {
      const { env, io, options, run, ran, close } = await withHarness();
      const asked = io({ interactive, answer: true, run });

      const report = await setup(asked, { ...options, ...flags }, env);

      await close();
      expect(asked.questions).toEqual([]);
      expect(ran).toEqual([]);
      expect(report.lines.join("\n")).toMatch(ADD);
      expect(report.lines).toContain(
        `Claude Code has a plugin as well: \`ukt setup --data-dir ${options.dataDir}\` at a terminal says what it does and sends, and asks before it installs it.`,
      );
    },
  );

  test("asks nothing where the harness is not there, or has the plugin already", async () => {
    for (const has of [{ claude: false }, { installed: true }]) {
      const { env, io, options, run, ran, close } = await withHarness(has);
      const asked = io({ interactive: true, answer: true, run });
      await setup(asked, options, env);
      await close();
      expect(asked.questions).toEqual([]);
      expect(ran.map(({ line }) => line)).toEqual([LIST]);
    }
  });

  test("an install that fails is said, and the lines that work without it are given", async () => {
    const { env, io, options, run, close } = await withHarness({ fails: true });

    const report = await setup(io({ interactive: true, answer: true, run }), options, env);

    await close();
    expect(report.lines).toContain(
      "The plugin was not installed in Claude Code: Marketplace not found. The lines below do without it.",
    );
    expect(report.lines.join("\n")).toMatch(ADD);
  });

  test("where the server takes a token, the install is given it in its environment and no line says it", async () => {
    const { env, io, options, run, ran, close } = await withHarness({ needsToken: true });
    const asked = io({ interactive: true, answer: true, run });

    const report = await setup(asked, options, env);

    await close();
    const [listed, installed] = ran;
    expect(listed?.token).toBeUndefined();
    expect(installed?.token).toMatch(/^ukt_/);
    expect(installed?.line).toContain('"$UKT_TOKEN" | claude plugin configure');
    const told = [...report.lines, ...asked.errLines, ...ran.map(({ line }) => line)].join("\n");
    expect(told).not.toContain(installed?.token);
  });
});
