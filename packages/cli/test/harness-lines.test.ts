import { ANTIGRAVITY_SIGNED_IN } from "@uketsugi/contracts";
import { connectInfo, SERVER_NAME } from "@uketsugi/server";
import { expect, test } from "vitest";
import { connectLines } from "../src/harness-lines.ts";

test("Cursor's lines say which file to edit and what to put in it, not only the address", () => {
  const ORIGIN = "http://127.0.0.1:7410";
  const lines = connectLines(connectInfo(ORIGIN, null, false), "export UKT_TOKEN=x");

  const at = lines.indexOf("Cursor");
  expect(lines.slice(at, at + 3)).toEqual([
    "Cursor",
    '  Cursor has no command that adds a server. In ~/.cursor/mcp.json, under "mcpServers", add:',
    `  "${SERVER_NAME}": {"url": "${ORIGIN}/mcp"}`,
  ]);
});

test("Codex's lines say which file the block goes in, since it offers no command to type", () => {
  const lines = connectLines(
    connectInfo("http://127.0.0.1:7410", null, false),
    "export UKT_TOKEN=x",
  );
  const at = lines.indexOf("Codex");
  expect(lines.slice(at, at + 3)).toEqual([
    "Codex",
    `  codex mcp add ${SERVER_NAME} --url http://127.0.0.1:7410/mcp`,
    "  then put the block in ~/.codex/AGENTS.md: `ukt ui` shows it",
  ]);
});

test("Grok's lines say which file the block goes in, since it offers no command to type", () => {
  const lines = connectLines(
    connectInfo("http://127.0.0.1:7410", null, false),
    "export UKT_TOKEN=x",
  );
  const at = lines.indexOf("Grok");
  expect(lines.slice(at, at + 3)).toEqual([
    "Grok",
    `  grok mcp add ${SERVER_NAME} http://127.0.0.1:7410/mcp`,
    "  then put the block in ~/.grok/rules/uketsugi.md: `ukt ui` shows it",
  ]);
});

test("Antigravity's lines name its plugin, the way the README does, where the server has one, and Claude Code's still name its command", () => {
  const info = connectInfo("http://127.0.0.1:7410", { folder: "/opt/uketsugi/plugins" }, false);
  const lines = connectLines(info, "export UKT_TOKEN=x");
  const at = lines.indexOf("Antigravity");
  expect(lines.slice(at, at + 4)).toEqual([
    "Antigravity",
    `  agy mcp add ${SERVER_NAME} http://127.0.0.1:7410/mcp`,
    "  then install its plugin, which puts the block in place:",
    "  agy plugin install /opt/uketsugi/plugins/antigravity",
  ]);
  expect(lines.join("\n")).not.toContain("GEMINI.md");
  // What the plugin sends is said under its line, in the words the others use, and it is no "closing note, if you want" step.
  expect(lines[at + 4]).toContain("Where a language model reads your sessions");
  expect(lines[at + 4]).toContain(ANTIGRAVITY_SIGNED_IN);
  expect(lines.slice(at, at + 6).join("\n")).not.toContain("if you want its closing note");
  expect(lines.join("\n")).toContain(
    "then type /uketsugi:activate in a session (for that session only; type /uketsugi:setup once instead, and every session uses the memory)",
  );
});

test("a server with no plugins to give leaves the block to be put in by hand", () => {
  const lines = connectLines(
    connectInfo("http://127.0.0.1:7410", null, false),
    "export UKT_TOKEN=x",
  );
  expect(lines).toContain("  then put the block in ~/.gemini/GEMINI.md: `ukt ui` shows it");
});

test("Codex's and Grok's lines give a command for one run and the setting for every run, from the row, and Claude Code's give neither", () => {
  const info = connectInfo("http://127.0.0.1:7410", null, false);
  const lines = connectLines(info, "export UKT_TOKEN=x");
  for (const harness of info.harnesses.filter(({ id }) => ["codex", "grok"].includes(id))) {
    const at = lines.indexOf(harness.name);
    const own = lines.slice(at, at + 12);
    expect(own, harness.name).toContain(`    ${harness.approve?.once}`);
    expect(own, harness.name).toContain(`    ${harness.approve?.setting.split("\n")[0]}`);
  }
  const claude = lines.indexOf("Claude Code");
  expect(lines.slice(claude, lines.indexOf("Antigravity")).join("\n")).not.toContain("nobody");
});

test("Codex's plugin comes after the server and the block, with what it asks of the person, and no word of a brief at the start", () => {
  const info = connectInfo("http://127.0.0.1:7410", { folder: "/opt/uketsugi/plugins" }, false);
  const lines = connectLines(info, "export UKT_TOKEN=x");
  const own = lines.slice(lines.indexOf("Codex"), lines.indexOf("Grok")).join("\n");
  expect(own).toContain("then put the block in ~/.codex/AGENTS.md");
  expect(own).not.toContain("which puts the block in place");
  expect(own).toContain(
    "codex plugin marketplace add /opt/uketsugi/plugins && codex plugin add uketsugi@uketsugi",
  );
  expect(own).toContain("closing note");
  expect(own).toContain("/hooks");
  expect(own).not.toMatch(/brief at the start|brief at its start/);
});
