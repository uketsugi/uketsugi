/** What a person is told to take out comes from the harness rows: the plugin where the plugin is the block, the block's file where the harness's own variable puts it. */
import { connectInfo } from "@uketsugi/server";
import { expect, test } from "vitest";
import { setup } from "../src/setup.ts";
import { uninstall } from "../src/uninstall.ts";
import { account } from "./machine.ts";

test("says the same of every row, since it cannot know the road taken: the plugin if it was installed and the block if it is in the file", async () => {
  const { dataDir, env, io } = await account();
  const text = (await uninstall(io(), { dataDir, yes: true }, env)).lines.join("\n");

  for (const row of connectInfo("", { folder: "" }, false).harnesses) {
    if (row.plugin !== undefined)
      expect(text).toContain(`${row.name}'s plugin, if you installed it: ${row.plugin.remove}`);
    if (row.instruction_file !== undefined)
      expect(text).toContain(
        `${row.name}'s block, if it is in ${row.instruction_file}: delete the lines`,
      );
  }
  expect(text).toContain("Antigravity's block, if it is in ~/.gemini/GEMINI.md");
  expect(text).toContain("Claude Code's plugin, if you installed it");
});

test("names the file Claude Code reads where its own variable moves it, as set-up's brief does, and the usual one where there is no home to ask", async () => {
  const { dataDir, env, io } = await account();
  const moved = { ...env, CLAUDE_CONFIG_DIR: "/srv/claude-config" };

  const text = (await uninstall(io(), { dataDir, yes: true }, moved)).lines.join("\n");
  const noHome = { ...moved, HOME: "" };
  const without = (await uninstall(io(), { dataDir, yes: true }, noHome)).lines.join("\n");

  expect(text).toContain("Claude Code's block, if it is in /srv/claude-config/CLAUDE.md");
  expect(text).not.toContain("~/.claude/CLAUDE.md");
  expect(without).toContain("Claude Code's block, if it is in ~/.claude/CLAUDE.md");
});

test("says, of a server that moved to another port, to take out every harness the rows can remove, not two by name", async () => {
  const { env, io, options } = await account();
  const alone = { ...options, service: false, yes: true };
  await setup(io(), alone, env);

  const moved = (await setup(io(), { ...alone, port: "7498" }, env)).lines.join("\n");

  for (const { remove } of connectInfo("", { folder: "" }, false).harnesses)
    if (remove !== undefined) expect(moved).toContain(`\`${remove}\``);
});
