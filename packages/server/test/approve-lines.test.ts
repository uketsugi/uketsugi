/**
 * How a person allows this server's tools beforehand (`Harness.approve`): a whole command for one
 * run, and the setting to write for good with their own editor. No line of ours edits a person's
 * settings file: a shell line cannot read TOML, and the ones that tried made files the harness could
 * not open. What a row says is what `docs/agents.md` says, to the line.
 */
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { connectInfo } from "../src/connect.ts";

const rows = connectInfo("http://127.0.0.1:7410", null, false).harnesses.filter(
  (harness) => harness.approve !== undefined,
);

test("only Codex and Grok have one, since only their add commands have no option for it", () => {
  expect(rows.map((row) => row.id)).toEqual(["codex", "grok"]);
});

test("each row's command and setting are lines of docs/agents.md", () => {
  const written = new Set(
    readFileSync(new URL("../../../docs/agents.md", import.meta.url), "utf8")
      .split("\n")
      .map((line) => line.trim()),
  );
  for (const { id, approve } of rows) {
    for (const line of [approve?.once ?? "", ...(approve?.setting.split("\n") ?? [])])
      expect(written.has(line), `${id}: ${line}`).toBe(true);
  }
});

test("the command names this server's tools and runs the harness itself, and nothing edits a file", () => {
  const once = Object.fromEntries(rows.map((row) => [row.id, row.approve?.once ?? ""]));
  expect(once["codex"]).toMatch(
    /^codex exec -c 'mcp_servers\.uketsugi\.default_tools_approval_mode="approve"' ".+"$/,
  );
  expect(once["grok"]).toContain("--allow 'MCPTool(uketsugi__*)'");
  for (const row of rows) {
    expect(row.approve?.once, row.id).not.toMatch(/\b(sed|awk|cp|mv|tee)\b|>>?\s*\S*config/);
    expect(row.approve?.says, row.id).toContain("this server's tools and nothing else");
  }
});

test("the setting says what to do where the file has the heading or the setting already", () => {
  for (const row of rows) expect(row.approve?.file, row.id).toContain("cannot be read");
});

test("a command that allows more than the server's tools is never described as allowing nothing else", () => {
  for (const { id, approve } of rows) {
    const more = /Bash\(/.test(approve?.once ?? "");
    expect(approve?.once_says.includes("nothing else"), id).toBe(!more);
  }
  const grok = rows.find((row) => row.id === "grok")?.approve;
  expect(grok?.once_says).toContain(
    "the two shell commands that the block asks for: `git remote get-url origin` and `uname -n`",
  );
  expect(grok?.once_says).toContain(
    "ends the whole session at the first command that is not allowed",
  );
});

test("docs/agents.md says what each command allows in the row's words", () => {
  const docs = readFileSync(new URL("../../../docs/agents.md", import.meta.url), "utf8").replace(
    /\s+/g,
    " ",
  );
  for (const { id, approve } of rows) {
    if (id === "grok") expect(docs, id).toContain(approve?.once_says);
  }
});

test("Grok's printed rules are the block's own commands, and none of them is a program that writes", () => {
  // A Bash rule of Grok's is a plain prefix that does not look at a redirection or an --output
  // option, so a rule for `cat`, `echo` or `git diff` would admit `cat a > f` and `git diff --output=f`.
  const grok = rows.find((row) => row.id === "grok");
  const rules = [...(grok?.approve?.once.matchAll(/--allow 'Bash\(([^)]*)\)'/g) ?? [])].map(
    (found) => found[1],
  );
  expect(rules).toEqual(["git remote get-url origin", "uname -n"]);
  expect(grok?.approve?.once).not.toMatch(/Bash\([^)]*\*\)/);
  const block = connectInfo("http://127.0.0.1:7410", null, false).block;
  for (const rule of rules) expect(block).toContain(rule);
  expect(grok?.approve?.once_says).toContain("a redirection included");
  expect(grok?.approve?.once_says).toContain("does not make every unattended run reach the memory");
  expect(grok?.approve?.once_says).toContain("A way to try, not one that has been shown");
});
